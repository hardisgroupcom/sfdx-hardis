---
title: Orgs Manager (VS Code)
description: How to use the Orgs Manager of the VS Code SFDX Hardis extension - connect orgs, group them by project, pick the default org and Dev Hub, reconnect an expired session, run org operations and forget the orgs you no longer need.
---
<!-- markdownlint-disable MD013 -->

# Orgs Manager

The Orgs Manager lists every Salesforce org your computer is connected to, tells you which ones still work, and gathers the actions you run on one org: open it, make it the default, reconnect it, freeze its users, prepare a sandbox refresh. Tokens and URLs are handled by the Salesforce CLI and sfdx-hardis: nothing sensitive is shown or logged.

![Orgs Manager](assets/images/orgs-manager.gif)

## Open it

- Click **Orgs Manager** in the side bar.
- Click the **Orgs Manager** card of the [Welcome panel](vscode-extension-welcome.md).
- Click the org type badge (**PROD**, **SANDBOX**, **SCRATCH**...) in the status bar.

## Find and connect your orgs

![Orgs Manager, annotated](assets/images/annotated/vscode-guide/orgs-manager--find.png)

- The list shows the orgs you are likely to use. Turn on **(1)** to also see the others, such as expired scratch orgs.
- **(2)** reloads the list and checks again the connection of every org.
- **(3)** connects a new org. A command asks for the type of org (production, sandbox, custom login URL) and an alias, then opens the Salesforce login page in your browser. Once you log in, the org appears in the list.
- **(4)** marks your default org, used by every command that does not ask for one, and your default Dev Hub.
- **(5)** flags an org whose session expired or was revoked. Reconnect it from its row menu.

The **Type** column is colored like the window: red for a production org, orange for an org the CI/CD of the opened project deploys to, green for its other sandboxes, grey for a sandbox of another project, teal for a scratch org and blue for a Developer Edition. See [Per-org colors](vscode-extension-customize.md#color-vs-code-by-org-type).

## Group your orgs

![Orgs Manager groups, annotated](assets/images/annotated/vscode-guide/orgs-manager-groups.png)

The orgs of one project are grouped on their own: sandboxes with their production org, scratch orgs with their Dev Hub. A group starts from two orgs of the same My Domain. A Developer Edition org that kept its generated My Domain (`orgfarm-...`) stays in **Ungrouped**.

When the workspace is a sfdx-hardis project, the group of its orgs is tagged **This project**, with a colored bar on its left, and listed first until you drag the groups into your own order.

- **(1)** shows the name of the group and its number of orgs. Click the chevron to fold the group, drag the grip on its left to move it up or down.
- **(2)** drags an org to another place in its group, onto another group, or onto **Ungrouped** to take it out. Drop it on a row to choose its place: a line shows where it lands. When the row is checked, every checked org moves with it. **Move to group...** in the row menu moves an org without the mouse.
- **(3)** renames the group, puts its orgs back in the default order, or deletes the group. Deleting a group keeps its orgs: they stay connected and move to **Ungrouped**.
- **(4)** creates an empty group to drag orgs into. The menu next to it puts the **Ungrouped** orgs back in the default order, or resets all your group changes: the orgs are grouped by project again, and none is disconnected.

In each group, the default order is the default org, the default Dev Hub, then production, Developer Edition, sandbox and scratch orgs. The group of the opened project follows the pipeline instead: production, then the sandboxes its CI/CD deploys to from the closest to production (preprod, uat, integration...), then the other sandboxes, Developer Edition and scratch orgs. Drag an org to change it.

The grouping never undoes what you did: a renamed group keeps receiving the new orgs of its project, a deleted group is not built again, and an org you moved by hand stays where you put it. Groups are saved in VS Code, not in the project, and follow you to your other computers with Settings Sync.

## Work on one org

![Row menu of the Orgs Manager](assets/images/annotated/vscode-guide/orgs-manager-row-menu.png)

Click the arrow at the end of a row. Its menu **(1)** holds the actions that apply to this org (a Dev Hub, a sandbox and a scratch org each show their own):

| Action | What it does |
|---|---|
| **Open** | Opens the org in your browser, already logged in |
| **Set as Default Org** / **Set as Default Dev Hub** | Makes it the org commands use when they do not ask |
| **Reconnect** | Logs in again when the session expired |
| **Freeze users** / **Unfreeze users** | Freezes users before a sensitive deployment, then gives them back access |
| **Purge obsolete flows versions** | Deletes the inactive versions of your Flows |
| **Rotate External Client App credentials** | Generates new credentials for an External Client App |
| **Activate .invalid user emails in sandbox** | Removes the `.invalid` suffix a sandbox adds to user emails (sandboxes only) |
| **Sandbox refresh: Before Refresh** / **After Refresh** | Saves what a refresh destroys, then restores it (sandboxes only) |
| **Delete scratch org(s)** | Deletes the scratch org (scratch orgs only) |
| **Move to group...** | Moves the org to another group, or to **Ungrouped** (when you have groups) |
| **Remove** | Forgets the org on this computer. The org itself is not touched |

## Clean up the list

![Clean up the Orgs Manager](assets/images/annotated/vscode-guide/orgs-manager--cleanup.png)

- **(1)** forgets in one click every org that is disconnected, deleted, expired, or a production org. It only shows when there is something to remove.
- To forget chosen orgs, check their rows **(2)**, then click **Forget selected**, which appears in the header.

Forgetting an org only removes its connection from this computer. Connect it again when you need it.

## Customize

The color of the status bar follows the type of the default org you select here. See [Per-org colors](vscode-extension-customize.md#color-vs-code-by-org-type).
