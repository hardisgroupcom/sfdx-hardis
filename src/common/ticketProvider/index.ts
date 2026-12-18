import c from "chalk";
import sortArray from '../utils/sortArray.js';
import { JIRA_HOST_PLACEHOLDER, JiraProvider } from "./jiraProvider.js";
import { clearTicketCollectionIssues, TicketProviderRoot, type TicketReleaseVersion } from "./ticketProviderRoot.js";
import { uxLog } from "../utils/index.js";
import { GenericTicketingProvider } from "./genericProvider.js";
import { AzureBoardsProvider } from "./azureBoardsProvider.js";
import { CommonPullRequestInfo } from "../gitProvider/index.js";
import { getConfig } from "../../config/index.js";
import { t } from '../utils/i18n.js';
import { SfError } from "@salesforce/core";
import { ServiceNowProvider } from "./serviceNowProvider.js";
import { AhaProvider } from "./ahaProvider.js";
import { TicketDetails, TicketDetailsOptions } from "./utils/ticketDetails.js";
import { PostCommentOptions, PostCommentResult, assertValidMarker } from "./utils/ticketComment.js";
import { TICKET_ERROR } from "./utils/ticketOperations.js";
import { getProviderCliFailure, getProviderTokenInfo, joinDetailSentences, ProviderConnectionStatus } from "../utils/providerCliAuthUtils.js";
import { redactSecrets } from "../utils/secretMaskingUtils.js";

export type TicketProviderKey = "jira" | "azure" | "servicenow" | "aha" | "generic";

/**
 * Options handed to every `getTicketsFromString()`.
 *
 * `config` is read once by the caller and passed down, so scanning a Pull Request does not re-read
 * the project configuration once per connector.
 */
export interface TicketsFromStringOptions {
  pullRequestInfo?: CommonPullRequestInfo | null;
  commits?: any[];
  config?: any;
}

/**
 * Static surface every ticketing connector exposes.
 *
 * All of them are declared the same way and live in the same list: what differs between two
 * connectors is the value of their flags, never the shape of their class. `supportsTicketDetails`
 * is the only capability that is not universal - the generic connector has no API to call, so it
 * can collect references but never fetch a ticket in full.
 */
export type TicketProviderClass = {
  new(config: any): TicketProviderRoot;
  providerKey: TicketProviderKey;
  providerLabel: string;
  supportsTicketDetails: boolean;
  /** True for a connector able to post a comment on a ticket (every connector with an API) */
  supportsComments: boolean;
  isAvailable(config: any): boolean;
  /** What to set for the connector to be available, for the connection check */
  getConnectionHelp(): string;
  matchesTicketId(ticketId: string, config?: any): boolean;
  getTicketsFromString(text: string, options: TicketsFromStringOptions): Promise<Ticket[]>;
  /** Only implemented by connectors able to complete their own configuration from the git remote */
  autoDetectFromGitRemote?: () => Promise<void>;
  /**
   * True for a connector that only reads references when `ticketingProvider` names it. Needed by a
   * connector whose references look like those of another one (PROJ-123 is a JIRA key and an Aha!
   * feature): without a declared provider, the references stay with the connectors that always run.
   */
  onlyWhenDeclared?: boolean;
};

export const allTicketProviders: TicketProviderClass[] = [
  JiraProvider,
  GenericTicketingProvider,
  AzureBoardsProvider,
  ServiceNowProvider,
  AhaProvider,
];

/** Connectors `sf hardis ticket post-comment` can post a comment with */
export function ticketCommentProviderKeys(): TicketProviderKey[] {
  return allTicketProviders.filter((provider) => provider.supportsComments).map((provider) => provider.providerKey);
}

/** Connectors `sf hardis ticket get` can fetch a full ticket from */
export function ticketDetailsProviderKeys(): TicketProviderKey[] {
  return allTicketProviders.filter((provider) => provider.supportsTicketDetails).map((provider) => provider.providerKey);
}

/**
 * The connectors that read the references of a project.
 *
 * `ticketingProvider` set in .sfdx-hardis.yml: the connector it names, and no other. Not set: every
 * connector except those that only run when declared, which is where a PROJ-123 reference is a JIRA
 * key by default.
 */
export function activeTicketProviders(config: any = {}): TicketProviderClass[] {
  const declared = String(config?.ticketingProvider || "").toUpperCase();
  const named = declared ? allTicketProviders.filter((provider) => provider.providerKey.toUpperCase() === declared) : [];
  return named.length > 0 ? named : allTicketProviders.filter((provider) => !provider.onlyWhenDeclared);
}

export abstract class TicketProvider {
  // The connectors left out by ticketingProvider are named once per run, not once per Pull Request
  private static skippedProvidersReported = false;

  /**
   * Whether each ticketing system of the project accepts the credentials sfdx-hardis has for it:
   * the one `ticketingProvider` declares, otherwise every configured one. A connector with an API
   * is asked who it authenticates as; the generic connector has none, so configured is connected.
   */
  public static async checkConnections(): Promise<ProviderConnectionStatus[]> {
    const config = await getConfig("project");
    const pool = activeTicketProviders(config);
    for (const provider of pool) {
      if (provider.autoDetectFromGitRemote) {
        await provider.autoDetectFromGitRemote();
      }
    }
    const declared = Boolean(config?.ticketingProvider);
    const providersToCheck = declared ? pool : pool.filter((provider) => provider.isAvailable(config));
    if (providersToCheck.length === 0) {
      return [{ type: "ticketing", provider: null, label: null, connected: false, tokenSource: null, detail: t('connectionCheckNoTicketing') }];
    }
    const statuses: ProviderConnectionStatus[] = [];
    for (const providerClass of providersToCheck) {
      statuses.push(await this.checkProviderConnection(providerClass, config));
    }
    return statuses;
  }

  static getInstances(config: any): TicketProviderRoot[] {
    const ticketProviders: TicketProviderRoot[] = [];
    for (const provider of allTicketProviders) {
      if (provider.isAvailable(config)) {
        ticketProviders.push(new provider(config));
      }
    }
    return ticketProviders;
  }

  // Returns all providers ticket references from input string
  public static async getProvidersTicketsFromString(text: string, options: TicketsFromStringOptions = {}): Promise<Ticket[]> {
    const tickets: Ticket[] = [];
    const optionsWithConfig: TicketsFromStringOptions = { ...options, config: options.config || (await getConfig("project")) };
    const activeProviders = activeTicketProviders(optionsWithConfig.config);
    this.reportSkippedProviders(optionsWithConfig.config, activeProviders);
    for (const ticketProvider of activeProviders) {
      const providerTickets = await ticketProvider.getTicketsFromString(text, optionsWithConfig);
      tickets.push(...providerTickets);
    }
    // JIRA recognizes any PROJ-123 identifier, even with no JIRA host configured, and then links
    // it to a placeholder host. When another provider claims the same identifier with a real URL,
    // that one is the ticket: the placeholder would only add a dead link next to it. And when the
    // project declares another ticketing system, a placeholder is never a ticket: it is a release
    // name or a date ("Release 2026-09") that happens to have the shape of a JIRA key.
    // Only a ticketing system the project itself declares counts here. Azure
    // Boards, for one, reports itself available from the SYSTEM_* variables an
    // Azure DevOps pipeline sets by itself: a team running there while tracking
    // its work in JIRA would otherwise lose every JIRA reference, silently,
    // for the single reason that JIRA_HOST is not set yet.
    const otherProviderConfigured = GenericTicketingProvider.isAvailable(optionsWithConfig.config);
    const withoutPlaceholders = tickets.filter(
      (ticket) =>
        !(
          ticket.provider === "JIRA" &&
          ticket.url?.startsWith(JIRA_HOST_PLACEHOLDER) &&
          (otherProviderConfigured ||
            tickets.some((other) => other !== ticket && other.id === ticket.id && other.provider !== "JIRA"))
        )
    );
    const ticketsSorted: Ticket[] = sortArray(withoutPlaceholders, { by: ["id"], order: ["asc"] });
    return ticketsSorted;
  }

  // Adds ticket info by calling ticket providers APIs when possible
  public static async collectTicketsInfo(tickets: Ticket[]): Promise<Ticket[]> {
    clearTicketCollectionIssues();
    const config = await getConfig("project");
    const ticketProviders = this.getInstances(config);
    const missingProvider = missingTicketProviderLog(config);
    if (missingProvider?.level === "warning") {
      uxLog("warning", this, c.yellow('[TicketProvider] ' + missingProvider.text));
    } else if (missingProvider) {
      uxLog("log", this, c.grey('[TicketProvider] ' + missingProvider.text));
    }
    for (const ticketProvider of ticketProviders) {
      if (ticketProvider.isActive) {
        await ticketProvider.collectTicketsInfo(tickets);
      }
    }
    return tickets;
  }

  /**
   * Deep fetch of a single ticket, with its description, comments, links and attachments.
   *
   * The provider is deduced from the shape of the identifier (PROJ-123 -> JIRA, or the connector
   * `ticketingProvider` names when it recognizes that shape too, 1234 / AB-1234 -> Azure Boards,
   * INC0012345 -> ServiceNow) unless `providerKey` forces one. Throws an explicit
   * SfError rather than returning null when nothing can handle the identifier, so the caller can
   * report which variables are missing instead of an empty result.
   */
  public static async getTicketDetails(
    ticketId: string,
    options: TicketDetailsOptions & { providerKey?: TicketProviderKey } = {}
  ): Promise<TicketDetails | null> {
    const trimmedId = (ticketId || "").trim();
    const { provider, providerClass } = await this.resolveProviderForTicket(trimmedId, options.providerKey, "supportsTicketDetails");
    uxLog("action", this, c.cyan('[TicketProvider] ' + t('ticketDetailsFetching', { ticketId: trimmedId, provider: providerClass.providerLabel })));
    return provider.getTicketDetails(trimmedId, options);
  }

  /**
   * The connector of a ticket operation, with a stable error name on every failure.
   *
   * With a `ticketId`, the connector is found as `getTicketDetails` finds it. Without one (ticket
   * list, whoami, meta), `providerKey` names it, or else the only configured connector is taken.
   */
  public static async resolveProvider(
    options: { ticketId?: string; providerKey?: TicketProviderKey } = {}
  ): Promise<{ provider: TicketProviderRoot; providerClass: TicketProviderClass }> {
    const trimmedId = (options.ticketId || "").trim();
    if (trimmedId) {
      try {
        return await this.resolveProviderForTicket(trimmedId, options.providerKey, "supportsTicketDetails");
      } catch (e) {
        const message = (e as Error).message;
        // resolveProviderForTicket only fails on an unknown shape or on a missing configuration
        const name = message === t('ticketDetailsUnknownIdShape', { ticketId: trimmedId }) ? TICKET_ERROR.notFound : TICKET_ERROR.providerNotConfigured;
        throw new SfError(message, name);
      }
    }
    const config = await getConfig("project");
    // --provider names the connector; otherwise ticketingProvider of .sfdx-hardis.yml does, as for ticket ids
    const pool = options.providerKey ? allTicketProviders : activeTicketProviders(config);
    const candidates = pool.filter(
      (provider) => provider.supportsTicketDetails && (!options.providerKey || provider.providerKey === options.providerKey)
    );
    for (const provider of candidates) {
      if (provider.autoDetectFromGitRemote) {
        await provider.autoDetectFromGitRemote();
      }
    }
    const available = candidates.filter((provider) => provider.isAvailable(config));
    if (available.length === 0) {
      throw new SfError(
        t('ticketListProviderNotConfigured', { providers: candidates.map((provider) => provider.providerLabel).join(", ") }),
        TICKET_ERROR.providerNotConfigured
      );
    }
    if (available.length > 1) {
      throw new SfError(
        t('ticketListAmbiguousProvider', { providers: available.map((provider) => provider.providerKey).join(", ") }),
        TICKET_ERROR.providerNotConfigured
      );
    }
    return { provider: new available[0](config), providerClass: available[0] };
  }

  /**
   * Post a markdown comment on one ticket, the provider being found as `getTicketDetails` finds it.
   * Never throws: a ticket that cannot be commented on comes back as a `failed` result, so a caller
   * posting on several tickets reports each one.
   */
  public static async postComment(
    ticketId: string,
    markdown: string,
    options: PostCommentOptions & { providerKey?: TicketProviderKey } = {}
  ): Promise<PostCommentResult> {
    const trimmedId = (ticketId || "").trim();
    let providerLabel = options.providerKey || "";
    try {
      assertValidMarker(options.marker);
      const { provider, providerClass } = await this.resolveProviderForTicket(trimmedId, options.providerKey, "supportsComments");
      providerLabel = providerClass.providerLabel;
      return await provider.postComment(trimmedId, markdown, options);
    } catch (e) {
      return { ticketId: trimmedId, provider: providerLabel, action: "failed", error: (e as Error).message };
    }
  }

  // Process Ticket providers actions after a deployment: comments and labels, then the release
  // version of a versioned branch, only when releaseVersioningTicketVersions asks for it (off by
  // default): allCandidates writes every version, finalOnly only the final one.
  public static async postDeploymentActions(
    tickets: Ticket[],
    org: string,
    pullRequestInfo: CommonPullRequestInfo | null,
    options: { releaseVersion?: TicketReleaseVersion | null } = {}
  ) {
    const config = await getConfig("project");
    const ticketProviders = this.getInstances(config);
    const releaseVersion = options.releaseVersion || null;
    const ticketVersions = config.releaseVersioningTicketVersions || "none";
    const recordVersion =
      releaseVersion !== null &&
      (ticketVersions === "allCandidates" || (ticketVersions === "finalOnly" && releaseVersion.final));
    for (const ticketProvider of ticketProviders) {
      if (ticketProvider.isActive) {
        await ticketProvider.postDeploymentComments(tickets, org, pullRequestInfo);
        if (recordVersion) {
          await ticketProvider.recordReleaseVersion(tickets, releaseVersion as TicketReleaseVersion);
        }
      }
    }
    return tickets;
  }

  /**
   * The connector that handles one identifier, for a capability (`supportsTicketDetails`,
   * `supportsComments`). Several connectors can recognize the same identifier: the ones reading the
   * references of the project come first, and an identifier none of them recognizes (a ServiceNow
   * number typed in a JIRA project) is still routed by its shape, among the connectors that always
   * run. Throws an explicit SfError naming what is missing when nothing can handle it.
   */
  private static async resolveProviderForTicket(
    ticketId: string,
    providerKey: TicketProviderKey | undefined,
    capability: "supportsTicketDetails" | "supportsComments"
  ): Promise<{ provider: TicketProviderRoot; providerClass: TicketProviderClass }> {
    const config = await getConfig("project");
    const capableProviders = allTicketProviders.filter((provider) => provider[capability]);
    let shapeMatches = capableProviders.filter((provider) =>
      providerKey ? provider.providerKey === providerKey : provider.matchesTicketId(ticketId, config)
    );
    if (!providerKey) {
      const active = activeTicketProviders(config);
      const activeMatches = shapeMatches.filter((provider) => active.includes(provider));
      shapeMatches = activeMatches.length > 0 ? activeMatches : shapeMatches.filter((provider) => !provider.onlyWhenDeclared);
    }
    if (shapeMatches.length === 0) {
      throw new SfError(t('ticketDetailsUnknownIdShape', { ticketId }));
    }
    // A provider may be able to complete its own configuration (Azure Boards reads the organization
    // and the project from the git remote). Runs before isAvailable(), which is synchronous and
    // cannot look at the remote itself. Only the candidates matching the identifier are prepared,
    // so a JIRA key never triggers a git call.
    for (const provider of shapeMatches) {
      if (provider.autoDetectFromGitRemote) {
        await provider.autoDetectFromGitRemote();
      }
    }
    const available = shapeMatches.filter((provider) => provider.isAvailable(config));
    if (available.length === 0) {
      throw new SfError(
        t('ticketDetailsProviderNotConfigured', {
          ticketId,
          providers: shapeMatches.map((provider) => provider.providerLabel).join(", "),
        })
      );
    }
    if (available.length > 1) {
      throw new SfError(
        t('ticketDetailsAmbiguousProvider', {
          ticketId,
          providers: available.map((provider) => provider.providerKey).join(", "),
        })
      );
    }
    return { provider: new available[0](config), providerClass: available[0] };
  }

  /**
   * A connector whose variables are defined, and that `ticketingProvider` leaves out, finds no
   * ticket anymore: say which ones, so missing references are not a mystery.
   */
  private static reportSkippedProviders(config: any, activeProviders: TicketProviderClass[]): void {
    if (this.skippedProvidersReported || !config?.ticketingProvider) {
      return;
    }
    this.skippedProvidersReported = true;
    const skipped = allTicketProviders.filter((provider) => !activeProviders.includes(provider) && provider.isAvailable(config));
    if (skipped.length > 0) {
      uxLog("log", this, c.grey('[TicketProvider] ' + t('ticketProvidersSkipped', {
        declared: config.ticketingProvider,
        skipped: skipped.map((provider) => provider.providerLabel).join(", "),
      })));
    }
  }

  private static async checkProviderConnection(providerClass: TicketProviderClass, config: any): Promise<ProviderConnectionStatus> {
    const key = providerClass.providerKey;
    const status: ProviderConnectionStatus = { type: "ticketing", provider: key, label: providerClass.providerLabel, connected: false, tokenSource: null, detail: null };
    // A token read from a CLI is in a variable too: only the CLI failure says more than the help
    const cliFailure = getProviderCliFailure(key);
    if (!providerClass.isAvailable(config)) {
      status.detail = joinDetailSentences([providerClass.getConnectionHelp(), cliFailure]);
      return status;
    }
    status.tokenSource = getProviderTokenInfo(key)?.source || "env";
    if (!providerClass.supportsTicketDetails) {
      status.connected = true;
      return status;
    }
    try {
      await new providerClass(config).whoAmI();
      status.connected = true;
    } catch (e) {
      status.detail = redactSecrets(joinDetailSentences([
        t('connectionCheckTicketingRefused', { provider: providerClass.providerLabel, message: (e as Error).message }),
        providerClass.getConnectionHelp(),
        cliFailure,
      ]));
    }
    return status;
  }
}

/**
 * Why tickets get no details from a ticketing system, or null when one is connected. Neither case
 * fails anything: a project may have no ticketing system, and a local run usually lacks the CI/CD
 * variables of the declared one. Only the second is worth a warning, as it names what to set.
 */
export function missingTicketProviderLog(config: any = {}): { level: "warning" | "log"; text: string } | null {
  const declared = String(config?.ticketingProvider || "").toUpperCase();
  const declaredProvider = allTicketProviders.find((provider) => provider.providerKey.toUpperCase() === declared);
  if (declaredProvider && !declaredProvider.isAvailable(config)) {
    return {
      level: "warning",
      text: t('ticketProviderDeclaredNotConfigured', { provider: declaredProvider.providerLabel, help: declaredProvider.getConnectionHelp() }),
    };
  }
  if (!allTicketProviders.some((provider) => provider.isAvailable(config))) {
    return { level: "log", text: t('ticketProviderNotConfigured') };
  }
  return null;
}

export interface Ticket {
  provider: "JIRA" | "AZURE" | "GENERIC" | "SERVICENOW" | "AHA";
  id: string;
  url: string;
  subject?: string;
  body?: string;
  status?: string;
  statusLabel?: string;
  author?: string;
  authorLabel?: string;
  assignee?: string;
  assigneeLabel?: string;
  reporter?: string;
  reporterLabel?: string;
  foundOnServer?: boolean;
  /**
   * Internal identifier of the record in its ticketing system, when it differs from the reference
   * displayed to humans (a ServiceNow sys_id, where the ticket is referenced by its number).
   * Collected once, so posting the deployment comment does not need a second lookup.
   */
  providerRecordId?: string;
}
