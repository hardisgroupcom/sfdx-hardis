import { CONSTANTS } from "../../config/index.js";
import type { DeployTipActionDefinition } from "./deployTipActions.js";

/** Where a tip is matched: component errors, deployment level errors, or failed Apex tests */
export type DeployTipScope = "component" | "deployment" | "test";

/** A deployment error the deployment assistant recognizes, and how to solve it */
export interface DeployTipDefinition {
  // Unique, kebab-case
  name: string;
  // Unique: it gives the URL of the documentation page of the tip
  label: string;
  // Default: ["component"], matched on "Error <fullName> <problem>"
  appliesTo?: DeployTipScope[];
  expressionString?: string[];
  expressionRegex?: RegExp[];
  // Names of the generic tips this one hides when both match the same message
  replaces?: string[];
  // Documentation only
  context?: "destructiveChange";
  // Real messages, as the engine sees them: the tests check that each one gives this tip
  examples: string[];
  // Solution, where {1}, {2}... are the groups of the regex
  tip: string;
  deploymentAction?: DeployTipActionDefinition;
  // Set by getAllTips()
  docUrl?: string;
}

export function getAllTips(): DeployTipDefinition[] {
  const allTips = listAllTips().map((tip) => {
    tip.docUrl = `${CONSTANTS.DOC_URL_ROOT}/sf-deployment-assistant/${tip.label.replace(/[^a-zA-Z0-9 -]|\s/g, '-')}/`
    return tip;
  });

  return allTips;
}

function listAllTips(): DeployTipDefinition[] {
  return [
    {
      name: "api-version-error",
      label: "API Version error",
      examples: ["Error Account_Record_Page The FlexiPage apiVersion can't be \"66\""],
      expressionRegex: [/Error (.*) The (.*) apiVersion can't be "([0-9]+)"/gm],
      tip: `{1} metadata has probably been created/updated in a sandbox already upgraded to next platform version (ex: Sandbox in Summer'23 and Production in Spring'23)
- First, try to update the api version in the XML of {1} metadata file (decrement the number in <apiVersion>{3}.0</apiVersion>)
- If it still doesn't work because the metadata structure has changed between version, you may try a sf project:retrieve:start of the metadata by forcing --api-version at the end of the command.
      `,
    },
    {
      name: "allow-deployments-apex-jobs",
      label: "Allow deployment with pending Apex Jobs",
      examples: ["Error AccountBatch This Apex class has batch or future jobs pending or in progress. You can bypass this error by allowing deployments with Apex jobs in the Deployment Settings page in Setup."],
      expressionString: ["You can bypass this error by allowing deployments with Apex jobs in the Deployment Settings page in Setup."],
      tip: `Go to target org, in Setup -> Deployment Settings -> Activate option "Allow deployments of components when corresponding Apex jobs are pending or in progress."
`,
    },
    {
      name: "agent-user-no-access",
      label: "Agent running user has no access to the agent",
      examples: ["Error Customer_Agent User doesn't have access to agent"],
      expressionRegex: [/Error (.*) User doesn't have access to agent/gm],
      tip: `The running user of agent {1} (botUser in its AiAgentDefinition) exists in the target org, but cannot run agents
- Assign it the permission sets AgentforceServiceAgentBase, AgentforceServiceAgentUser and EinsteinGPTPromptTemplateUser, with the profile Einstein Agent User
- Or let sfdx-hardis create a user with sf org create agent-user: keep the built-in replacement rule builtin-agent-running-user on, and remove the replacement rule of your own that writes botUser. See ${CONSTANTS.DOC_URL_ROOT}/salesforce-ci-cd-agentforce-agents/#the-running-user-of-a-service-agent
`,
    },
    {
      name: "can-not-change-to-formula-field",
      label: "Can not change field type to a formula field",
      examples: ["Error Account.Score__c Cannot update a field from a Formula to something else"],
      expressionRegex: [/Error (.*) Cannot update a field from a Formula to something else/gm],
      tip: `You need to manually delete or rename the field in the target org to allow the deployment to pass
- First, try to manually delete field {1} in the target org
- if you can't delete {1}, rename it into {1}_ToDel, then once the deployment done, delete {1}_ToDel`,
    },
    {
      name: "can-not-change-type-due-to-existing-data",
      label: "Can not change type due to existing data",
      examples: ["Error Account.Status__c Cannot change type due to existing data"],
      expressionRegex: [/Error (.*) Cannot change type due to existing data/gm],
      tip: `It is usually not recommended to change types of fields, but if it's really necessary you can:
- Manually change the type of {1} in the target org
- If you can't manually change the type:
  - you may modify the dependencies (Formulas, Flows...) using {1}, so they don't use this field
  - you can also delete dependencies (Formulas, Flows...) using {1}, but make sure they are deployed again later
- More help: https://help.salesforce.com/s/articleView?id=000327186&type=1`,
    },
    {
      name: "can-not-change-which-global-value-set-this-picklist-uses",
      label: "Can not change field type with picklist",
      examples: ["Error Account.Region__c Cannot change which global value set this picklist uses"],
      expressionRegex: [/Error (.*) Cannot change which global value set this picklist uses/gm],
      tip: `You probably updated the type of field {1}, and Salesforce does not allow that with deployments. You can:
- Try to manually change the type of {1} directly in target org, but it may not be technically possible
- Delete field {1} in target org: it will be recreated after deployment (but you will lose data on existing records, so be careful if your target is a production org)
- Create another field with desired type and manage data recovery if the target is a production org`,
    },
    {
      name: "can-not-delete-custom-field",
      label: "Can not delete custom field",
      examples: ["Error Account.Old_Field__c This custom field is referenced elsewhere in salesforce.com. : Apex Class - AccountService"],
      context: "destructiveChange",
      expressionRegex: [/This (.*) is referenced elsewhere in salesforce.com/gm, /Le champ personnalisé (.*) est utilisé dans (.*)/gm],
      tip: `Custom field {1} can not be deleted because it is used elsewhere. Remove its references and try again
THIS MAY BE A FALSE POSITIVE if you are just testing the deployment, as destructiveChanges are deployed separately from updated items deployment check`,
    },
    {
      name: "flow-interviews-block-deletion",
      label: "Flow Interviews block Flow deletion",
      replaces: ["can-not-delete-custom-field"],
      examples: ["Error My_Flow This flow version is referenced elsewhere in salesforce.com. : Flow Interview - 0FoAa000000AbCdEFG"],
      context: "destructiveChange",
      expressionString: ["Flow Interview - "],
      tip: `A Flow version can not be deleted because Flow Interviews are still running on it.
- To let sfdx-hardis delete these Flow Interviews before deleting the Flow, set FLOW_DELETE_INTERVIEWS=true (or add FLOW_DELETE_INTERVIEWS on its own line in your Pull Request description, or set flowDeleteInterviews: true in .sfdx-hardis.yml)
- Caution: deleting Flow Interviews is irreversible and destroys in-flight process state`,
    },
    {
      name: "can-not-delete-record-type",
      label: "Can not delete record type",
      examples: ["Error Account.Old_Type Cannot delete record type through API"],
      context: "destructiveChange",
      expressionRegex: [/Error (.*) Cannot delete record type through API/gm],
      tip: `You need to manually delete record type {1} in target org
- Edit record type {1}, uncheck "Active"
- Delete record type {1}`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Delete record type {1}",
        parameters: { setting: "recordTypes", config: { deletions: [{ fullName: "{1}" }] } },
      },
    },
    {
      name: "can-not-find-folder",
      label: "Can not find folder",
      examples: ["Error Sales/Pipeline_Report Cannot find folder:Sales"],
      expressionRegex: [/Error (.*) Cannot find folder:(.*)/gm],
      tip: `Folder {2} is missing.
- If folder {2} is existing in sources, add it in related package.xml
- If folder {2} is not existing in DX sources, please use sf hardis:project:clean:retrievefolders to retrieve it
- If both previous solutions did not work, go create manually folder {2} in target org
`,
    },
    {
      name: "can-not-find-user",
      label: "Can not find user",
      examples: ["Error Shared_Reports Cannot find a user that matches any of the following usernames: john.doe@acme.com.dev; remove the user from the component and try deploying again."],
      expressionRegex: [/Error (.*) Cannot find a user that matches any of the following usernames/gm],
      tip: `You made reference to username(s) in {1}, and those users probably do not exist in target org.
- Do not use named users, but user public groups for assignments -> https://help.salesforce.com/s/articleView?id=sf.creating_and_editing_groups.htm&type=5
- or Create matching user(s) in the target deployment org
- or Remove the XML part referring to hardcoded usernames

Example of XML you have to remove in {1}:

<folderShares>
  <accessLevel>Manage</accessLevel>
  <sharedTo>nicolas.vuillamy@hardis-scratch-po-tgci-root-develop_20220412_0604.com</sharedTo>
  <sharedToType>User</sharedToType>
</folderShares>`,
    },
    {
      name: "can-not-find-user-2",
      label: "Can not find user (2)",
      examples: ["Error Case_Assignment In field: assignedTo - no User named john.doe@acme.com.dev found"],
      expressionRegex: [/Error (.*) In field: (.*) - no User named (.*) found/gm],
      tip: `You made reference to username {3} in {1}, and it probably does not exist in the target org.
- Do not use named users, but user public groups for assignments -> https://help.salesforce.com/s/articleView?id=sf.creating_and_editing_groups.htm&type=5
- or Create matching user {3} in the target deployment org
- or open {1} metadata and remove the XML part referring to hardcoded username {3}`,
    },
    {
      name: "can-not-update-field-to-something-else",
      label: "Cannot update a field to a Summary from something else",
      examples: ["Error Account.Total__c Cannot update a field to a Summary from something else"],
      expressionRegex: [/Error (.*) Cannot update a field to a (.*) from something else/gm],
      tip: `You probably updated the type of field {1} to type {2}, and Salesforce does not allow that with deployments. You can:
- Try to manually change the type of {1} directly in target org, but it may not be technically possible
- Delete field {1} in target org: it will be recreated after deployment (but you will lose data on existing records, so be careful if your target is a production org)
- Create another field with desired type and manage data recovery if the target is a production org`,
    },
    {
      name: "change-matching-rule",
      label: "Change Matching Rule",
      examples: ["Error Account.Standard_Account_Match_Rule Before you change a matching rule, you must deactivate it"],
      expressionRegex: [/Error (.*) Before you change a matching rule, you must deactivate it/gm],
      tip: `To be able to deploy, you must go in target org setup to manually deactivate matching rule {1}`,
    },
    {
      name: "condition-missing-reference",
      label: "Condition missing reference",
      examples: ["Error Account_Flow field integrity exception: unknown (A condition has a reference to Account.Old__c, which doesn't exist.)"],
      expressionRegex: [/Error (.*) field integrity exception: unknown \(A condition has a reference to (.*), which doesn't exist.\)/gm],
      tip: `There is a reference to {2} in {1}, and {2} is not found. You can either:
- Add {2} in your deployment sources and make sure it is named in package.xml
- Remove the reference to {2} in {1}
`,
    },
    {
      name: "could-not-retrieve-field-info",
      label: "Couldn't retrieve or load information on the field",
      examples: ["Error Account_Record_Page Something went wrong. We couldn't retrieve or load the information on the field: Account.Old__c."],
      expressionRegex: [/Error (.*) Something went wrong. We couldn't retrieve or load the information on the field: (.*)\./gm],
      tip: `There is a reference to {2} in {1}, and {2} is not found. You can either:
- Commit {2} in your deployment sources and make sure it is named in package.xml
- Remove the reference to {2} in {1}
`,
    },
    {
      name: "custom-object-not-found",
      label: "Custom object not found",
      examples: ["Error Admin In field: field - no CustomObject named Invoice__c found"],
      expressionRegex: [/Error (.*) In field: field - no CustomObject named (.*) found/gm],
      tip: `A reference to a custom object {2} is not found in {1}:
- If you renamed the custom object, do a search/replace in sources with previous object name and new object name
- If you deleted the custom object, or if you don't want to deploy it, do a search on the custom object name, and remove XML elements referencing it
- If the object should exist, make sure it is in force-app/main/default/objects and that the object name is in manifest/package.xml in CustomObject section
You may also have a look to command sf hardis:project:clean:references
`,
    },
    {
      name: "custom-field-not-found",
      label: "Custom field not found",
      examples: ["Error PS_Admin In field: field - no CustomField named User.expcloud__Portal_Username__c found"],
      expressionRegex: [/Error (.*) In field: (.*) - no CustomField named (.*)\.(.*) found/gm],
      tip: `A reference to a custom field {3}.{4} is not found in {1}:
- If you renamed {3}.{4}, do a search/replace in {1} with previous field name and {4}
- If you deleted {3}.{4}, or if you don't want to deploy it, do a search on {4} in all sources, and remove all XML elements referring to {3}.{4} (except in destructiveChanges.xml)
- If {3}.{4} should exist, make sure it is in force-app/main/default/objects/{3}/fields and that {3}.{4} is in manifest/package.xml in CustomField section
- If {3}.{4} is standard, the error is because {3}.{4} is not available in the org you are trying to deploy to. You can:
  - Remove the reference to {4} in the XML of {1} ( maybe sf hardis:project:clean:references can clean automatically for you ! )
  - Activate the required features/license in the target org
`,
    },
    {
      name: "custom-field-rights-mandatory",
      label: "Mandatory custom field can not be in a profile/permission set",
      examples: ["Error Admin You cannot deploy to a required field: Account.Code__c"],
      expressionRegex: [/Error (.*) You cannot deploy to a required field: (.*)/gm],
      tip: `
- Search for {2} in source file XML of {1}, then remove the entries matching the results
Example of element to delete:
<fieldPermissions>
  <editable>true</editable>
  <field>{2}</field>
  <readable>true</readable>
</fieldPermissions>
`,
    },
    {
      name: "custom-metadata-not-found",
      label: "Custom metadata entry not found",
      examples: ["Error Account_Rules In field: field - no CustomMetadata named Setting__mdt.Default found"],
      expressionRegex: [/Error (.*) In field: (.*) - no CustomMetadata named (.*) found/gm],
      tip: `A reference to a custom metadata {3} of type {2} is not found in {1}:
- Are you sure you deployed {3} ?
- If you use a package.xml, is {3} present within type CustomMetadata ?
`,
    },
    {
      name: "expired-access-token",
      label: "Expired Access / Refresh Token",
      appliesTo: ["component", "deployment"],
      examples: ["Error authenticating with the refresh token due to: expired access/refresh token"],
      expressionString: ["expired access/refresh token"],
      tip: `Run command "Select another org" from Status panel (or sf hardis:org:select) to authenticate again to your org`,
    },
    {
      name: "missingDataCategoryGroup",
      label: "Missing Data Category Group",
      examples: ["Error Knowledge_Settings In field: DeveloperName - no DataCategoryGroup named Products found"],
      expressionRegex: [/Error (.*) In field: DeveloperName - no DataCategoryGroup named (.*) found/gm],
      tip: `If Data Category Group {2} is not existing yet in target org, you might need to:
- create it manually in target org before deployment
- comment DataCategoryGroup in {1} XML
`,
    },
    {
      name: "dependent-class-invalid",
      label: "Dependent class is invalid and needs recompilation",
      examples: ["Error AccountService Dependent class is invalid and needs recompilation: Class AccountHelper : Invalid type: Foo"],
      expressionRegex: [/Error (.*) Dependent class is invalid and needs recompilation/gm],
      tip: `Solve the other errors and this one will disappear !
`,
    },
    {
      name: "duplicate-value-platform-action-id-list",
      label: "Duplicate value Platform Action Id List",
      examples: ["Error Account-Account Layout duplicate value found: PlatformActionListId duplicates value on record with id: 0JIAa000000AbCd"],
      expressionString: ["duplicate value found: PlatformActionListId duplicates value on record with id"],
      tip: `There are probably issue with conflict management. Open the XML of the source item, and replace all <sortOrder> numbers to make an ascending order, starting with 0`,
    },
    {
      name: "duplicate-label",
      label: "Duplicate label",
      examples: ["Error Account.Status__c Duplicate label: Closed"],
      expressionRegex: [/Error (.*) Duplicate label: (.*)/gm],
      tip: `You probably renamed the API name of the picklist value with label {2} in {1}: the target org still has the value with its old API name, and the same label.
- A deployment action can rename the value in the target org before the deployment: replace OLD_API_NAME with its API name in the target org (Setup, the values of {1})
- Or rename it manually in the target org, then deploy again`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Rename picklist value {2} of {1}",
        parameters: {
          setting: "picklists",
          config: { picklistValues: [{ metadataType: "METADATA_TYPE", metadataFullName: "{1}", value: "OLD_API_NAME", newApiName: "NEW_API_NAME" }] },
        },
        toComplete: ["OLD_API_NAME", "NEW_API_NAME", "METADATA_TYPE"],
        resolve: resolvePicklistValueRename,
      },
    },
    {
      name: "email-template-missing",
      label: "Missing e-mail template",
      examples: ["Error Case_Alert In field: template - no EmailTemplate named Support/Case_Created found"],
      expressionRegex: [/In field: template - no EmailTemplate named (.*) found/gm],
      tip: `An email template should be present in the sources. To retrieve it, you can run:
sf project retrieve start -m EmailTemplate:{1} -o YOUR_ORG_USERNAME`,
    },
    {
      name: "empty-custom-object",
      label: "Empty custom object",
      examples: ["Error Invoice__c Must specify a non-empty label for the CustomObject"],
      expressionRegex: [/Error (.*) Must specify a non-empty label for the CustomObject/gm],
      tip: `The CustomObject {1} has been committed without its attributes: its .object-meta.xml has no label, so the target org can not create it.
This usually happens when an object is retrieved empty, for example an object owned by a managed package.
- Either retrieve {1} again and check that its .object-meta.xml really contains a label and the other object attributes:
  sf project retrieve start -m CustomObject:{1} -o SOURCE_ORG_USERNAME
- Or, if {1} does not belong to your project, remove it from the source files (objects/{1} folder) AND from the CustomObject section of manifest/package.xml`,
    },
    {
      name: "empty-item",
      label: "Empty source items",
      examples: ["Error Account Required field is missing: sharingOwnerRules"],
      expressionString: [
        "Required field is missing: sharingOwnerRules",
        "Required field is missing: standardValue",
        "Required field is missing: valueTranslation",
      ],
      tip: `You probably retrieved empty items, that must not be included within the SFDX project
To remove them, please run sf hardis:project:clean:emptyitems`,
    },
    {
      name: "enable-CRM-analytics",
      label: "Enable CRM Analytics",
      examples: ["Error Sales_Analytics The Analytics Cloud Integration User does not exist. It should be created by enabling the CRM Analytics Cloud preference"],
      expressionString: ["It should be created by enabling the CRM Analytics Cloud preference"],
      tip: `You must enable CRM Analytics (ex Wave, Einstein Analytics & Tableau CRM) in the target org.
You probably also need to add CRM Analytics Admin Permission Set assignment to the deployment user`,
    },
    {
      name: "error-parsing-file",
      label: "Error parsing file",
      examples: ["Error Account.Status__c Error parsing file: Element {http://soap.sforce.com/2006/04/metadata}valueSet invalid at this location"],
      expressionRegex: [/Error (.*) Error parsing file: (.*)/gm],
      tip: `There has been an error parsing the XML file of {1}: {2}
- Open file {1} and look where the error can be ! (merge issue, typo, XML tag not closed...)`,
    },
    {
      name: "field-must-not-be-required",
      label: "Read only layout field must not be Required",
      examples: ["Error Account-Account Layout Field:Code__c must not be Required"],
      expressionRegex: [/Field:(.*) must not be Required/gm],
      tip: `You probably made read only field {1} that was required before.
Find field {1} in the layout source XML, then replace Required by Readonly`,
    },
    {
      name: "field-not-available-for-element",
      label: "Field not available for element",
      examples: ["Error Account-Account Layout Field Code__c is not available for this element"],
      expressionRegex: [/Field (.*) is not available for/gm],
      tip: `You probably changed the type of field {1}.
Find field {1} in the source XML, and remove the section using it`,
    },
    {
      name: "formula-picklist-issue",
      label: "Formula picklist field issue",
      examples: ["Error Account.Is_Hot__c Picklist fields are only supported in certain functions."],
      expressionString: [
        "Picklist fields are only supported in certain functions.",
        "Les champs de liste de sélection sont pris en charge uniquement dans certaines fonctions.",
      ],
      tip: `You probably changed the type of a field that is used in a formula.
Update the formula to use a field compliant with formulas.
More details at https://help.salesforce.com/articleView?id=sf.tips_on_building_formulas.htm&type=5`,
    },
    {
      name: "flow-must-be-deleted-manually",
      label: "Flow must be deleted manually",
      replaces: ["insufficient-access-right-cross-reference-id"],
      examples: ["Error force-app/main/default/flows/My_Flow.flow My_Flow insufficient access rights on cross-reference id"],
      expressionRegex: [/.flow (.*) insufficient access rights on cross-reference id/gm],
      tip: `Flow {1} can not be deleted using deployments, please delete it manually in the target org using menu Setup -> Flows , context menu on {1} -> View details and versions -> Deactivate all versions -> Delete flow`,
    },
    {
      name: "insufficient-access-right-cross-reference-id",
      label: "Insufficient access rights on cross-reference id",
      examples: ["Error My_Flow insufficient access rights on cross-reference id"],
      expressionRegex: [/Error (.*) insufficient access rights on cross-reference id/gm],
      tip: `- If {1} is a Flow, it can not be deleted using deployments, please delete it manually in the target org using menu Setup -> Flows , context menu on {1} -> View details and versions -> Deactivate all versions -> Delete flow
- If you changed a custom field from unique to not unique, you need to manually make the change in the target org`,
    },
    {
      name: "invalid-formula-grouping-context",
      label: "Invalid formula grouping context",
      examples: ["Error Pipeline_Report Invalid custom summary formula definition: You must select a grouping context to use any report summary function."],
      expressionString: ["Invalid custom summary formula definition: You must select a grouping context to use any report summary function"],
      tip: `You need to update your Report definition. See workaround here -> https://salesforce.stackexchange.com/questions/294850/grouping-error-with-prevgroupval-function`,
    },
    {
      name: "invalid-report-type",
      label: "Invalid report type",
      examples: ["Error Sales/Pipeline_Report invalid report type"],
      expressionRegex: [/Error (.*) invalid report type/gm],
      tip: `Report type is missing for report {1}
- Open report {1} to see what report type is used
- Retrieve the report type from an org and add it to the sfdx sources`,
    },
    {
      name: "invalid-scope-mine",
      label: "Invalid scope:Mine, not allowed",
      examples: ["Error Account.My_Accounts Invalid scope:Mine, not allowed"],
      expressionString: ["Invalid scope:Mine, not allowed"],
      tip: `Replace Mine by Everything in the list view SFDX source XML.
Have a look at this command to manage that automatically 😊
${CONSTANTS.DOC_URL_ROOT}/hardis/org/fix/listviewmine/ 
`,
    },
    {
      name: "invalid-field-in-related-list",
      label: "Invalid field in related list",
      examples: ["Error Account-Account Layout Invalid field:SOLUTION.ISSUE in related list:RelatedSolutionList"],
      expressionRegex: [/Error (.*) Invalid field:(.*) in related list:(.*)/gm],
      tip: `Field {2} is unknown. You can:
- Activate the related feature license or option to make {2} existing in target org
- Update XML of {1} to remove reference to field {2} in the related list {3}
- Update XML of {1} to remove the whole related list {3}
Example of XML to remove:
<relatedLists>
  <fields>SOLUTION.ISSUE</fields>
  <fields>SOLUTION.SOLUTION_NUMBER</fields>
  <fields>SOLUTION.STATUS</fields>
  <fields>CORE.USERS.ALIAS</fields>
  <relatedList>RelatedSolutionList</relatedList>
</relatedLists>
`,
    },
    {
      name: "invalid-field-for-upsert",
      label: "Invalid field for upsert",
      examples: ["Error Account_Import Invalid field for upsert, must be an External Id custom or standard indexed field: Code__c (12:34)"],
      expressionRegex: [/Error (.*) Invalid field for upsert, must be an External Id custom or standard indexed field: (.*) \((.*)\)/gm],
      tip: `You tried to use field {2} for an upsert call in {1}.
- Is it declared as externalId ?
- Is the customIndex source file present in the deployment ?
- If it is declared as externalId and customIndex is present, you may have to go manually define the field as externalId in the target org
`,
    },
    {
      name: "invalid-type",
      label: "Invalid type",
      examples: ["Error AccountService Invalid type: AccountHelper (12:8)"],
      expressionRegex: [/Error (.*) Invalid type: (.*) \((.*)\)/gm],
      tip: `Apex error in {1} with unknown type {2} at position {3}. If {2} is a class name, try to fix it, or maybe it is missing in the files or in package.xml !`,
    },
    {
      name: "marketing-user-issue",
      label: "Campaign can not be updated",
      examples: ["Error Spring_Campaign The object \"Campaign\" can't be updated"],
      expressionString: [`The object "Campaign" can't be updated`],
      tip: `Add "MarketingUser" in project-scratch-def.json features
If it is already done, you may manually check "MarketingUser" field on the scratch org user`,
    },
    {
      name: "missing-field-middle-name",
      label: "Missing field MiddleName",
      replaces: ["variable-does-not-exist"],
      examples: ["Error ContactService Variable does not exist: MiddleName (8:20)"],
      expressionString: ["field MiddleName", "Variable does not exist: MiddleName"],
      tip: `MiddleNames must be activated in the target org.
- Help: https://help.salesforce.com/articleView?id=000332623&type=1&mode=1
- Scratch org setting:
"nameSettings": {
  "enableMiddleName": true
}`,
    },
    {
      name: "missing-field-suffix",
      label: "Missing field Suffix",
      examples: ["Error Contact_Form Invalid field Suffix for SObject Contact"],
      expressionString: ["field Suffix"],
      tip: `Suffix must be activated in the target org.
- Help: https://help.salesforce.com/articleView?id=000332623&type=1&mode=1
- Scratch org setting:
"nameSettings": {
  "enableNameSuffix": true
},`,
    },
    {
      name: "missing-field-synced-quote-id",
      label: "Missing field SyncedQuoteId",
      examples: ["Error Opportunity_Form Invalid field SyncedQuoteId for SObject Opportunity"],
      expressionString: [
        "field SyncedQuoteId",
        "Error  force-app/main/default/objects/Quote/Quote.object-meta.xml",
        "Error  force-app/main/default/objects/Opportunity/fields/SyncedQuoteId.field-meta.xml",
      ],
      tip: `Quotes must be activated in the target org.
- Help: https://help.salesforce.com/articleView?id=sf.quotes_enable.htm&type=5
- Scratch org setting:
"quoteSettings": {
  "enableQuote": true
}`,
    },
    {
      name: "missing-feature-account-contact-relation",
      label: "Missing feature ContactToMultipleAccounts",
      replaces: ["custom-object-not-found", "invalid-field-in-related-list"],
      examples: ["Error Admin In field: field - no CustomObject named AccountContactRelation found", "Error Contact-Contact Layout Invalid field:ACCOUNT.NAME in related list:RelatedContactAccountRelationList"],
      expressionString: [
        "no CustomObject named AccountContactRelation found",
        "Invalid field:ACCOUNT.NAME in related list:RelatedContactAccountRelationList",
      ],
      tip: `Contacts to multiple accounts be activated in the target org.
- Help: https://help.salesforce.com/articleView?id=sf.shared_contacts_set_up.htm&type=5
- Scratch org setting:
"features": ["ContactsToMultipleAccounts"]`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Enable Contacts to Multiple Accounts",
        parameters: { setting: "relateContactToMultipleAccounts", config: { enabled: true } },
      },
    },
    {
      name: "missing-feature-chatter-collaboration-groups",
      label: "Missing feature Chatter Collaboration Group",
      replaces: ["custom-object-not-found"],
      examples: ["Error Admin In field: field - no CustomObject named CollaborationGroup found"],
      expressionString: ["CollaborationGroup"],
      tip: `Chatter must be enabled in the target org, with records allowed in groups.
- Org: Setup -> Chatter settings -> Allow Records in Groups
- Scratch org setting:
"chatterSettings": {
  "allowRecordsInChatterGroup": true
},`,
    },
    {
      name: "missing-feature-enhanced-notes",
      label: "Missing feature Enhanced notes",
      replaces: ["missing-quick-action"],
      examples: ["Error Account-Account Layout In field: QuickAction - no QuickAction named FeedItem.ContentNote found"],
      expressionString: ["FeedItem.ContentNote"],
      tip: `Enhanced Notes must be activated in the target org.
- Org: Setup -> Notes settings -> Enable Notes
- Scratch org setting:
"enhancedNotesSettings": {
  "enableEnhancedNotes": true
},`,
    },
    {
      name: "missing-feature-ideas",
      label: "Missing feature Ideas notes",
      replaces: ["record-type-not-found"],
      examples: ["Error Admin In field: recordType - no RecordType named Idea.InternalIdeasIdeaRecordType found"],
      expressionString: ["Idea.InternalIdeasIdeaRecordType"],
      tip: `Ideas must be activated in the target org.
- Org: https://help.salesforce.com/articleView?id=networks_enable_ideas.htm&type=0
- Scratch org setting:
"ideasSettings": {
  "enableIdeas": true
}`,
    },
    {
      name: "missing-feature-live-agent",
      label: "Missing feature Live Agent",
      replaces: ["custom-object-not-found"],
      examples: ["Error Admin In field: field - no CustomObject named LiveChatTranscript found"],
      expressionString: ["LiveChatTranscript", "LiveChatButton", "LiveChatDeployment", "LiveAgentSession"],
      tip: `Chat (formerly Live Agent) must be activated in the target org.
- Org: Setup -> Chat Settings -> Enable Chat
- Scratch org feature: LiveAgent`,
    },
    {
      name: "missing-feature-product-request",
      label: "Missing feature Product Request",
      replaces: ["custom-object-not-found"],
      examples: ["Error Admin In field: field - no CustomObject named ProductRequest found"],
      expressionString: ["ProductRequest"],
      tip: `ProductRequest object is not available in the target org.
Maybe you would like to clean its references within Profiles / PS using the following command ?
sf hardis:project:clean:references , then select "ProductRequest references"`,
    },
    {
      name: "missing-feature-social-customer-service",
      label: "Missing feature Social Customer Service",
      replaces: ["custom-field-not-found"],
      examples: ["Error Admin In field: field - no CustomField named SocialPersona.AreWeFollowing found"],
      expressionString: ["SocialPersona.AreWeFollowing"],
      tip: `Social Customer Service must be activated in the target org.
- Org: Setup -> https://help.salesforce.com/articleView?id=sf.social_customer_service_setup_enable.htm&type=5
- Scratch org feature: SocialCustomerService`,
    },
    {
      name: "missing-feature-translation-workbench",
      label: "Missing feature Translation Workbench",
      examples: ["Error force-app/main/default/reports/Sales/Pipeline.report-meta.xml Sales/Pipeline Invalid value for filterlanguage"],
      expressionRegex: [/report-meta.xml(.*)filterlanguage/gm],
      tip: `Translation workbench must be activated in the target org.
- Org: Setup -> https://help.salesforce.com/articleView?id=sf.customize_wbench.htm&type=5
- Scratch org:
"languageSettings": {
  "enableTranslationWorkbench":  true,
  "enableEndUserLanguages": true
}`,
    },
    {
      name: "missing-feature-opportunity",
      label: "Missing feature Opportunity Teams",
      replaces: ["custom-object-not-found"],
      examples: ["Error Admin In field: field - no CustomObject named OpportunityTeamMember found"],
      expressionString: ["OpportunityTeam"],
      tip: `Opportunity Teams must be activated in the target org.
- Org: Setup -> Opportunity Team Settings -> Enable Team Selling
- Scratch org:
"opportunitySettings": {
  "enableOpportunityTeam": true
}`,
    },
    {
      name: "missing-feature-workdotcom",
      label: "Missing Feature Work.Com",
      replaces: ["custom-object-not-found"],
      examples: ["Error Admin In field: field - no CustomObject named WorkBadgeDefinition found"],
      expressionString: ["WorkBadgeDefinition"],
      tip: `Work.com feature must be activated in the target org.
- Org & Scratch: https://developer.salesforce.com/docs/atlas.en-us.workdotcom_dev_guide.meta/workdotcom_dev_guide/wdc_cc_setup_dev_org.htm`,
    },
    {
      name: "missing-multi-currency",
      label: "Missing multi-currency field",
      replaces: ["custom-field-not-found"],
      examples: ["Error Admin In field: field - no CustomField named Account.CurrencyIsoCode found"],
      expressionRegex: [/A reference to a custom field (.*)CurrencyIsoCode/gm, /no CustomField named (.*)\.CurrencyIsoCode found/gm],
      tip: `You probably need to activate MultiCurrency (from Setup -> Company information)`,
    },
    {
      name: "missing-object-package-xml",
      label: "Missing object referenced in package.xml",
      examples: ["Error Invoice__c An object Invoice__c of type CustomObject was named in package.xml, but was not found in zipped directory"],
      expressionRegex: [/An object (.*) of type (.*) was named in package.xml, but was not found in zipped directory/gm],
      tip: `You can either:
- Update the package.xml to remove the reference to the missing {2} {1}
- Add the missing {2} {1} in your project source files`,
    },
    {
      name: "missing-quick-action",
      label: "Missing Quick Action",
      examples: ["Error Account-Account Layout In field: QuickAction - no QuickAction named Account.New_Case found"],
      expressionRegex: [/Error (.*) In field: QuickAction - no QuickAction named (.*) found/gm],
      tip: `QuickAction {2} referred in {1} is unknown. You can either:
- Make sure your QuickAction {2} is present in source files and in package.xml
- If {2} is a standard QuickAction, activate related feature in target org
- Solve other errors that could impact QuickAction {2}
- Remove QuickAction {2} in the source XML of {1}. Example of XML to remove below:
<quickActionListItems>
  <quickActionName>FeedItem.RypplePost</quickActionName>
</quickActionListItems>`,
    },
    {
      name: "missing-report",
      label: "Missing report",
      examples: ["Error Sales_Dashboard The Pipeline report chart has a problem with the \"reportName\" field"],
      expressionRegex: [/Error (.*) The (.*) report chart has a problem with the "reportName" field/gm],
      tip: `{1} is referring to unknown report {2}. To retrieve it, you can run:
- sf project retrieve start -m Report:{2} -o YOUR_ORG_USERNAME
- If it fails, looks for the report folder and add it before report name to the retrieve command (ex: MYFOLDER/MYREPORTNAME)
`,
    },
    {
      name: "missing-sales-team",
      label: "Missing Sales Team",
      replaces: ["invalid-field-in-related-list"],
      examples: ["Error Account-Account Layout Invalid field:TEAM.MEMBER in related list:RelatedAccountSalesTeam"],
      expressionString: ["related list:RelatedAccountSalesTeam"],
      tip: `Account Teams must be activated in the target org.
- Org: Setup -> Account Teams -> Enable
- Scratch org setting:
"accountSettings": {
  "enableAccountTeams": true
}`,
    },
    {
      name: "multiple-sharing-rules",
      label: "sharing operation already in progress",
      examples: ["Error Account sharing operation already in progress"],
      expressionString: ["sharing operation already in progress"],
      tip: `You can not deploy multiple SharingRules at the same time. You can either:
- Remove SharingOwnerRules and SharingRule from package.xml (so it becomes a manual operation)
- Use sf hardis:work:save to generate a deploymentPlan in .sfdx-hardis.json,
- If you are trying to create a scratch org, add DeferSharingCalc in features in project-scratch-def.json
`,
    },
    {
      name: "network-issue",
      label: "Network issue",
      examples: ["Error (1): read ECONNRESET"],
      expressionString: ["ECONNABORTED", "ECONNRESET"],
      tip: `The network connection has been aborted, this is a purely technical issue.
Try again, and if you still see errors, check the status of Salesforce instance on https://status.salesforce.com`,
    },
    {
      name: "not-available-for-deploy-for-this-org",
      label: "Not available for deploy for this organization",
      examples: ["Error Sales_Policy Not available for deploy for this organization"],
      expressionRegex: [/Error (.*) Not available for deploy for this organization/gm],
      tip: `The user you use for deployments probably lacks of the rights (Profiles, Permission sets...) to manage {1}, or the feature of {1} is not enabled in the target org.
- Assign the deployment user to the good Permission Sets, or modify its profile rights, then try again
- If {1} is a User Access Policy, enable User Access Policies in the target org first (Setup -> User Management Settings)`,
    },
    {
      name: "not-valid-sharing-model",
      label: "Not valid sharing model",
      replaces: ["invalid-sharing-model-for-object"],
      examples: ["Error Invoice__c ReadWrite is not a valid sharing model for Invoice__c when Account sharing model is Private"],
      expressionRegex: [/Error (.*) (.*) is not a valid sharing model for (.*) when (.*) sharing model is (.*)/gm],
      tip: `It seems that Sharing Models of {1} and {4} are not compatible in target org.
- Use compatible sharing models between {1} and {4} by updating Sharing model of {1} or {4}
- Make sure that sfdx sources {1}.object-meta.xml and {4}.object-meta.xml and in the files, and that {1} and {4} are in package.xml in CustomObject block
- You may directly update sharingModel in XML. For example, replace <sharingModel>ReadWrite</sharingModel> by <sharingModel>Private</sharingModel> in {3}.object-meta.xml
`,
    },
    {
      name: "picklist-sharing-not-supported",
      label: "Picklist sharing is not supported",
      examples: ["Error Account.Type__c Picklist sharing is not supported"],
      expressionString: ["Picklist sharing is not supported"],
      tip: `You probably changed the type of a field.
Go manually make the change in the target org, so the deployment will pass
`,
    },
    {
      name: "picklist-value-not-found",
      label: "Picklist value not found",
      examples: ["Error Account.Partner Picklist value: Hot in picklist: Rating__c not found"],
      expressionRegex: [/Picklist value: (.*) in picklist: (.*) not found/gm],
      tip: `Sources have references to value {1} of picklist {2}
- If picklist {2} is standard, add the picklist to sfdx sources by using "sf project retrieve start -m StandardValueSet:{2}", then save again
- Else, perform a search in all code of {1}, then remove XML tags referring to {1} (for example in record types metadatas)
- If value {1} exists but is inactive in the target org, a deployment action can activate it: replace OBJECT_NAME by the object of picklist {2} (or, for a standard value set, use "metadataType":"StandardValueSet" and "metadataFullName":"{2}")
- If value {1} was renamed in the sources, rename it in the target org instead: the same picklists setting does it with "newApiName" (https://amtrack.github.io/sfdx-browserforce-plugin/settings/picklists/)
`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Activate value {1} of picklist {2}",
        parameters: {
          setting: "picklists",
          config: { picklistValues: [{ metadataType: "CustomField", metadataFullName: "OBJECT_NAME.{2}", value: "{1}", active: true }] },
        },
        toComplete: ["OBJECT_NAME"],
      },
    },
    {
      name: "please-choose-a-different-name",
      label: "Please choose a different name",
      examples: ["Error Invoice__c This Invoice already exists or has been previously used. Please choose a different name."],
      expressionRegex: [/Error (.*) This (.*) already exists or has been previously used(.*)Please choose a different name./gm],
      tip: `- Rename {1} in the target org, then try again the deployment. if it succeeds, delete the renamed item.
- or Delete {1} in the target org, then try again the deployment
`,
    },
    {
      name: "profile-default-app",
      label: "Missing profile default application",
      examples: ["Error Sales You can't remove the only default app from the profile."],
      expressionString: ["You can't remove the only default app from the profile."],
      tip: `You must have a default application for a profile. You can:
 - Update it in UI
 - Update the XML of the profile to set "true" in the <default> tag of one of the applicationVisibilities item.
 Ex:
 <applicationVisibilities>
    <application>standard__LightningSales</application>
    <default>true</default>
    <visible>true</visible>
</applicationVisibilities>`,
    },

    {
      name: "recipe-must-specify-dataflow",
      label: "CRM Analytics: A Recipe must specify a DataFlow",
      examples: ["Error Sales_Recipe A Recipe must specify a Dataflow"],
      expressionRegex: [/Error (.*) A Recipe must specify a Dataflow/gm],
      tip: `You must include related WaveDataFlow {1} in sources (and probably in package.xml too).
To retrieve it, run: sf project retrieve start -m WaveDataFlow:{1} -o SOURCE_ORG_USERNAME
You can also retrieve all analytics sources in one shot using sf hardis:org:retrieve:source:analytics -o SOURCE_ORG_USERNAME
  - https://salesforce.stackexchange.com/a/365453/33522
  - https://help.salesforce.com/s/articleView?id=000319274&type=1`,
    },
    {
      name: "record-type-not-found",
      label: "Record Type not found",
      examples: ["Error Admin In field: recordType - no RecordType named Account.Partner found"],
      expressionRegex: [/Error (.*) In field: recordType - no RecordType named (.*) found/gm],
      tip: `An unknown record type {2} is referenced in {1}
- If record type {2} is not supposed to exist, perform a search in all files of {1}, then remove matching XML elements referring to this record type
- If record type {2} is supposed to exist, you may have to create it manually in the target org to make the deployment pass
`,
    },
    {
      name: "role-below-org-default",
      label: "Objects rights on a role is below org default",
      examples: ["Error Sales_Manager access level below organization default"],
      expressionString: ["access level below organization default"],
      tip: `Your org wide settings default must be lower than the level defined in roles:
- If you are in a scratch org, it can be fixable using "objectProperties" in project-scratch-def.json (see "Set Object-Level Sharing Settings" paragraph in page https://developer.salesforce.com/docs/atlas.en-us.sfdx_dev.meta/sfdx_dev/sfdx_dev_scratch_orgs_def_file.htm)
- If you are in a sandbox/dev/prod org, you need to update default org wide settings before deployment. See https://www.sfdcpoint.com/salesforce/organization-wide-defaults-owd-in-salesforce/
            `,
    },
    {
      name: "sharing-not-supported",
      label: "Unsupported sharing configuration",
      examples: ["Error Contact Sharing rules are not supported for Contact since it's org wide default is Controlled by Parent"],
      expressionRegex: [/not supported for (.*) since it's org wide default is/gm],
      tip: `Consistency error between {1} sharing settings and {1} object configuration
Please check https://salesforce.stackexchange.com/questions/260923/sfdx-deploying-contact-sharing-rules-on-a-fresh-deployment
If you already did that, please try again to run the job`,
    },
    {
      name: "sharing-may-be-useless",
      label: "A sharing rule may be useless",
      examples: ["Error Account Required field is missing: sharingCriteriaRules"],
      expressionString: ["Required field is missing: sharingCriteriaRules"],
      tip: `Are you sure you need this sharing rule ? You may remove it from the sfdx project`,
    },
    {
      name: "sharing-recalc-lock",
      label: "Sharing recalculation lock",
      examples: ["Error Account The sharing calculation you requested can't be processed now because it interferes with another operation already in progress"],
      expressionString: [
        "because it interferes with another operation already in progress",
        "Le calcul de partage demandé ne peut être traité maintenant car il interfère avec une autre opération en cours",
        "The sharing calculation you requested can't be processed right now",
      ],
      tip: `Another sharing recalculation is running in the target org.
- Wait for it to finish, then run the job again
- If you changed a field from MasterDetail to Lookup, you must do it manually in the target org before being able to deploy`,
    },
    {
      name: "send-email-disabled",
      label: "Send email is disabled",
      replaces: ["unknown-user-permission"],
      examples: ["Error Admin Unknown user permission: SendExternalEmailAvailable"],
      expressionString: ["Send Email is disabled or activities are not allowed", "Unknown user permission: SendExternalEmailAvailable"],
      tip: `Go to Email -> Deliverability -> Select value "All emails"`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Allow all emails in Deliverability",
        parameters: { setting: "emailDeliverability", config: { accessLevel: "All email" } },
      },
    },
    {
      name: "shared-activities-not-deployable",
      label: "Shared Activities can not be deployed",
      examples: ["Error Activity You can't use the Tooling API or Metadata API to enable or disable Shared Activities. To enable this feature, visit the Activity Settings page in Setup."],
      expressionString: ["You can't use the Tooling API or Metadata API to enable or disable Shared Activities"],
      tip: `The Metadata API can not change Shared Activities (Allow Users to Relate Multiple Contacts to Tasks and Events)
- Remove allowUsersToRelateMultipleContactsToTasksAndEvents from Activities.settings-meta.xml in your sources
- To enable it, go to Setup -> Activity Settings in the target org, or use a deployment action
- Once enabled, it can not be disabled (only Salesforce support can)`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Enable Shared Activities",
        parameters: { setting: "activitySettings", config: { allowUsersToRelateMultipleContactsToTasksAndEvents: true } },
      },
    },
    {
      name: "einstein-conversation-insights-not-enabled",
      label: "Einstein Conversation Insights not enabled",
      examples: ["Error ConversationalIntelligence There was an error enabling or disabling a setting: OrgPreferences.GenECI"],
      expressionRegex: [
        /There was an error enabling or disabling a setting: OrgPreferences\.(CallSummarization|GenECI)/gm,
        /Error ConversationalIntelligence (enableECICallScoring)\s*$/gm,
      ],
      tip: `The ConversationalIntelligence settings of your sources turn on {1}, that needs Einstein Conversation Insights already turned on in the target org: turning it on in the same deployment is not enough
- Turn on Einstein Conversation Insights in the target org (Setup -> Einstein Conversation Insights), or use a deployment action that waits until it is completely on
- Once turned on, it can not be turned off with Browserforce
- If Call Summaries still fails to turn on with the Metadata API, remove enableCallSummarization from ConversationalIntelligence.settings-meta.xml and use the callSummaries setting of Browserforce instead (https://amtrack.github.io/sfdx-browserforce-plugin/settings/callSummaries/)`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Turn on Einstein Conversation Insights",
        parameters: { setting: "einsteinConversationInsights", config: { enabled: true } },
      },
    },
    {
      name: "lightning-experience-theme-not-found",
      label: "Lightning Experience theme not found",
      examples: ["Error LightningExperience In field: activeThemeName - no LightningExperienceTheme named Lightning found"],
      expressionRegex: [/no LightningExperienceTheme named (.*) found/gm],
      tip: `Lightning Experience theme {1} is not in the target org
- If {1} is a custom theme, add LightningExperienceTheme:{1} to your sources
- If {1} is a standard theme (Lightning, LightningBlue...), the Metadata API can not activate it: remove activeThemeName from LightningExperience.settings-meta.xml in your sources, then activate the theme in Setup -> Themes and Branding, or with a deployment action`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Activate Lightning Experience theme {1}",
        parameters: { setting: "lightningExperienceSettings", config: { activeThemeName: "{1}" } },
      },
    },
    {
      name: "history-tracking-not-enabled",
      label: "History tracking not enabled on object",
      examples: ["Error Account.Code__c The entity: Account does not have history tracking enabled"],
      expressionRegex: [/The entity: (.*) does not have history tracking enabled/gm],
      tip: `A field tracks its history, but history tracking is not enabled on object {1} in the target org
- Enable it in the sources: add <enableHistory>true</enableHistory> to the object {1} metadata and deploy it with the field
- For a Person Account field, the Metadata API can not enable it: use Setup -> Object Manager -> {1} -> Fields & Relationships -> Set History Tracking, or a deployment action`,
      deploymentAction: {
        type: "browser",
        when: "pre-deploy",
        label: "Enable history tracking on {1}",
        parameters: { setting: "historyTracking", config: [{ objectApiName: "{1}", enableHistoryTracking: true }] },
      },
    },
    {
      name: "sort-order-error",
      label: "Sort order must be in sequential order",
      examples: ["Error Account.Standard_Account_Duplicate_Rule SortOrder must be in sequential order from 1. (Duplicate Rule)"],
      expressionRegex: [/Error (.*) SortOrder must be in sequential order from/gm],
      tip: `You probably have a default DuplicateRule in the target org. Retrieve it from target org, or delete it manually in target org, so you can deploy.
Ref: https://developer.salesforce.com/forums/?id=9060G000000I6SoQAK`,
    },
    {
      name: "test-case-async-exception",
      label: "Async exception in test class",
      examples: ["Error AccountTest System.AsyncException: Database.executeBatch cannot be called from a batch start, batch execute, or future method. Apex"],
      expressionRegex: [/System.AsyncException: (.*) Apex/gm],
      tip: `This may be a test class implementation issue in {1}.
Please check https://developer.salesforce.com/forums/?id=9060G0000005kVLQAY`,
    },
    {
      name: "test-coverage-0-percent",
      label: "Test classes with 0% coverage",
      examples: ["Error AccountTrigger Test coverage of selected Apex Trigger is 0%, at least 1% test coverage is required"],
      expressionRegex: [/Error (.*) Test coverage of selected Apex (Trigger|Class) is 0%/gm],
      tip: `Apex {2} {1} is not covered at all by the test classes of the deployment: every trigger needs at least 1% coverage.
- Add a test class that runs {1}, or add it to the tests of the deployment
- Make sure that none of the classes and triggers of the deployment is 0% covered`,
    },
    {
      name: "test-deployment-issue",
      label: "Can not test item deployment in simulation mode",
      examples: ["Error Invoice__c.Account__c Test only deployment cannot update a field from a Lookup to MasterDetail"],
      expressionRegex: [/Test only deployment cannot update/gm],
      tip: `THIS IS A FALSE POSITIVE
When effective deployment will happen, it should pass`,
    },
    {
      name: "unknown-perm-create-audit-fields",
      label: "Unknown user permission: CreateAuditFields",
      replaces: ["unknown-user-permission"],
      examples: ["Error Admin Unknown user permission: CreateAuditFields"],
      expressionString: ["Unknown user permission: CreateAuditFields"],
      tip: `You need to enable the "Create audit field" permission in the target org
Please check https://help.salesforce.com/articleView?id=000334139&type=1&mode=1`,
    },
    {
      name: "unknown-perm-field-service-access",
      label: "Unknown user permission: FieldServiceAccess",
      replaces: ["unknown-user-permission"],
      examples: ["Error Admin Unknown user permission: FieldServiceAccess"],
      expressionString: ["Unknown user permission: FieldServiceAccess"],
      tip: `You need to enable the "Field Service Access" permission in the target org
Please check https://help.salesforce.com/articleView?id=sf.fs_enable.htm&type=5`,
    },
    {
      name: "unknown-user-permission",
      label: "Unknown user permission",
      examples: ["Error Admin Unknown user permission: ManageDataIntegrations"],
      expressionString: ["Unknown user permission:"],
      tip: `You can:
- enable the related permission in the target org
- or remove references to the permission in source XML files (Probably a Profile or a Permission set)`,
    },
    {
      name: "variable-does-not-exist",
      label: "Variable does not exist",
      examples: ["Error AccountService Variable does not exist: accountList (12:8)"],
      expressionRegex: [/Error (.*) Variable does not exist: (.*) \((.*)\)/gm],
      tip: `Apex error in {1} with unknown variable {2} at position {3}. If {2} is a class name, try to fix it, or maybe it is missing in the files or in package.xml !`,
    },
    {
      name: "visibility-not-allowed-for-type",
      label: "Visibility is not allowed for type",
      examples: ["Error Config__mdt Cannot set the visibility for a CustomMetadata to Protected unless you are in a developer organization with a namespace"],
      expressionRegex: [/Error (.*) set the visibility for a (.*) to Protected unless you are in a developer/gm],
      tip: `Update the visibility of {1} to "Public"`,
    },
    {
      name: "wave-digest-error",
      label: "Tableau CRM / Wave digest error",
      examples: ["Error Sales_Dataflow Fix the sfdcDigest node errors and then upload the file again"],
      expressionString: ["Fix the sfdcDigest node errors and then upload the file again"],
      tip: `Go to the target org, open profile "Analytics Cloud Integration User" and add READ rights to the missing object fields `,
    },
    // Profiles and permission sets
    {
      name: "standard-app-not-found",
      label: "Standard application not found",
      replaces: ["custom-application-not-found"],
      examples: ["Error Sales_User In field: application - no CustomApplication named standard__SalesCloudMobile found"],
      expressionRegex: [/Error (.*) In field: application - no CustomApplication named (standard__\S+) found/gm],
      tip: `{1} gives access to the standard application {2}, which is not available in the target org: its feature or license is not enabled there.
- Enable the feature or license that brings {2} in the target org
- Or remove the <applicationVisibilities> block of {2} from {1}`,
    },
    {
      name: "custom-application-not-found",
      label: "Custom application not found",
      examples: ["Error Sales_User In field: application - no CustomApplication named Sales_Console found"],
      expressionRegex: [/Error (.*) In field: application - no CustomApplication named (.*) found/gm],
      tip: `{1} gives access to the application {2}, which is not in the target org.
- Add the CustomApplication {2} to your sources and to the CustomApplication section of package.xml
- Or remove the <applicationVisibilities> block of {2} from {1}`,
    },
    {
      name: "standard-profile-permission-not-modifiable",
      label: "Permission can not be modified on a standard profile",
      examples: ["Error Read Only You may not modify the permission ViewSetup while editing a Standard Profile"],
      expressionRegex: [/Error (.*) You may not modify the permission (.*) while editing a Standard Profile/gm],
      tip: `A deployment can not give or remove permission {2} on the standard profile {1}.
- Remove the <userPermissions> block of {2} from {1}
- If users need {2}, give it with a permission set
- If {2} comes with a feature, enable the same feature in the source and target orgs`,
    },
    {
      name: "permission-depends-on-permissions",
      label: "Permission depends on other permissions",
      examples: ["Error Support Permission ManageCases depends on permission(s): EditCaseComments"],
      expressionRegex: [/Error (.*) Permission (.*) depends on permission\(s\): (.*)/gm],
      tip: `In {1}, permission {2} needs {3}.
- Add the <userPermissions> of {3} with <enabled>true</enabled> to {1}
- Or remove {2} from {1}`,
    },
    {
      name: "unknown-perm-dev-hub",
      label: "Unknown user permission: Dev Hub permissions",
      replaces: ["unknown-user-permission"],
      examples: ["Error Admin Unknown user permission: packaging2promoteversion"],
      expressionRegex: [/Error (.*) Unknown user permission: (\w*Packaging2\w*)/gmi],
      tip: `Permission {2} only exists in an org where Dev Hub is enabled (usually production): the target org of {1} does not have it.
- Remove the <userPermissions> block of {2} from {1} in your sources
- Or, if the target org is the production org, enable Dev Hub there (Setup -> Dev Hub)`,
    },
    {
      name: "custom-tab-not-found",
      label: "Custom tab not found",
      examples: ["Error Admin In field: tab - no CustomTab named Invoice__c found"],
      expressionRegex: [/Error (.*) In field: tab - no CustomTab named (.*) found/gm],
      tip: `{1} sets the visibility of tab {2}, which is not in the target org.
- If {2} is a custom tab, add it to your sources and to the CustomTab section of package.xml
- If {2} is a standard tab, enable the feature that brings it in the target org
- Or remove the <tabVisibilities> block of {2} from {1} (sf hardis:project:clean:references can help)`,
    },
    {
      name: "custom-permission-not-found",
      label: "Custom permission not found",
      examples: ["Error Admin In field: customPermission - no CustomPermission named Bypass_Validation found"],
      expressionRegex: [/Error (.*) In field: customPermission - no CustomPermission named (.*) found/gm],
      tip: `{1} grants custom permission {2}, which is not in the target org.
- Add the CustomPermission {2} to your sources and package.xml
- Or remove the <customPermissions> block of {2} from {1}`,
    },
    {
      name: "apex-class-access-not-found",
      label: "Apex class access not found",
      examples: ["Error Admin In field: apexClass - no ApexClass named InvoiceController found"],
      expressionRegex: [/Error (.*) In field: apexClass - no ApexClass named (.*) found/gm],
      tip: `{1} gives access to Apex class {2}, which is not in the target org.
- Add the ApexClass {2} to your sources and package.xml
- Or remove the <classAccesses> block of {2} from {1}`,
    },
    {
      name: "not-a-valid-tab",
      label: "Tab settings on an object without tab",
      examples: ["Error Admin You can't edit tab settings for Invoice__c, as it's not a valid tab."],
      expressionRegex: [/Error (.*) You can't edit tab settings for (.*), as it's not a valid tab/gm],
      tip: `{1} sets the visibility of the tab of {2}, but {2} has no tab in the target org.
- Add the CustomTab of {2} to your sources and package.xml
- Or remove the <tabVisibilities> block of {2} from {1}`,
    },
    {
      name: "quicktext-not-a-valid-tab",
      label: "QuickText is not a valid tab",
      examples: ["Error Admin QuickText is not a valid Tab"],
      expressionString: ["QuickText is not a valid Tab"],
      tip: `Quick Text is not enabled in the target org.
- Enable Quick Text in the target org (Setup -> Quick Text Settings)
- Or remove the <tabVisibilities> block of standard-QuickText from the profile`,
    },
    {
      name: "profile-referenced-elsewhere",
      label: "Profile referenced elsewhere",
      context: "destructiveChange",
      examples: ["Error Old_Sales_Profile This profile is referenced elsewhere in Salesforce. Remove the usage and try again."],
      expressionRegex: [/Error (.*) This profile is referenced elsewhere in Salesforce/gm],
      tip: `Profile {1} can not be deleted while something uses it in the target org (users, a Login Flow, a Connected App...).
- Assign its users to another profile, and remove the other usages in the target org
- Then deploy the deletion again`,
    },
    // Managed packages and namespaces
    {
      name: "cannot-modify-managed-object",
      label: "Cannot modify managed object",
      examples: ["Error acme__Admin Cannot modify managed object: entity=CustomPermissionSet, component=0PSAa000000AbCd, field=Description, state=installed"],
      expressionRegex: [/Error (.*) Cannot modify managed object: entity=(\w+), component=(\w+)/gm],
      tip: `{1} belongs to a managed package installed in the target org: only the vendor of the package can change it.
- Remove {1} from your sources and from package.xml
- Or let a deployment action remove it from package.xml before each deployment
- Use the same package version in the source and target orgs, so the retrieved item matches the installed one`,
      deploymentAction: {
        type: "remove-packagexml-items",
        when: "pre-deploy",
        label: "Remove managed item {1} from package.xml",
        parameters: { packageXmlItems: ["METADATA_TYPE:{1}"] },
        toComplete: ["METADATA_TYPE"],
      },
    },
    {
      name: "namespace-not-in-org",
      label: "Namespace not available in the target org",
      examples: ["Error acme__Score__c Cannot create a new component with the namespace: acme. Only components in the same namespace as the organization can be created through the API"],
      expressionRegex: [/Error (.*) Cannot create a new component with the namespace: (\w+)/gm],
      tip: `{1} uses namespace {2}, and the target org has neither this namespace nor the package that brings it.
- Install the package of namespace {2} in the target org before the deployment (installedPackages in .sfdx-hardis.yml)
- Or remove the {2}__ items from your sources and package.xml`,
    },
    {
      name: "workflow-rule-not-allowed",
      label: "Workflow Rules not allowed in this org",
      appliesTo: ["component", "deployment"],
      examples: ["INVALID_TYPE: Cannot use: WorkflowRule in this organization"],
      expressionString: ["Cannot use: WorkflowRule in this organization"],
      tip: `The edition of the target org does not allow Workflow Rules.
- Migrate the Workflow Rules to Flows (Setup -> Migrate to Flow)
- Meanwhile, remove the WorkflowRule items from package.xml, or let a deployment action do it before each deployment`,
      deploymentAction: {
        type: "remove-packagexml-items",
        when: "pre-deploy",
        label: "Remove Workflow Rules from package.xml",
        parameters: { packageXmlItems: ["WorkflowRule:*"] },
      },
    },
    // Objects, fields and sharing
    {
      name: "controlled-by-parent-without-master-detail",
      label: "ControlledByParent sharing without Master-Detail field",
      examples: ["Error Invoice_Line__c Cannot set sharingModel to ControlledByParent on a CustomObject without a MasterDetail relationship field"],
      expressionRegex: [/Error (.*) Cannot set sharingModel to ControlledByParent on a CustomObject without a MasterDetail relationship field/gm],
      tip: `{1} is deployed with sharing model ControlledByParent, but its Master-Detail field is not in the deployment.
- Add the Master-Detail field of {1} to your sources and package.xml, even if it did not change
- Or deploy the Master-Detail field first, then {1}`,
    },
    {
      name: "own-sharing-with-master-detail",
      label: "Own sharing model with a Master-Detail field",
      examples: ["Error Invoice_Line__c Cannot set sharingModel to ReadWrite on a CustomObject with a MasterDetail relationship field"],
      expressionRegex: [/Error (.*) Cannot set sharingModel to (\w+) on a CustomObject with a MasterDetail relationship field/gm],
      tip: `{1} has a Master-Detail field, so its sharing model must be ControlledByParent.
- Set <sharingModel>ControlledByParent</sharingModel> (and <externalSharingModel>) in the object file of {1}
- Or change the Master-Detail field into a Lookup first, if {1} needs its own sharing model`,
    },
    {
      name: "invalid-sharing-model-for-object",
      label: "Invalid sharing model for object",
      examples: ["Error Asset ControlledByParent is not a valid sharing model for Asset"],
      expressionRegex: [/Error (.*) (\w+) is not a valid sharing model for (\w+)/gm],
      tip: `Sharing model {2} is not allowed for {3} in the target org.
- Check the sharing models {3} accepts in the target org (Setup -> Sharing Settings)
- Set an accepted value in <sharingModel> and <externalSharingModel> of the object file of {3}`,
    },
    {
      name: "platform-event-inline-help-text",
      label: "Help text on a platform event field",
      examples: ["Error Order_Event__e.Status__c Cannot specify: inlineHelpText for platform event field"],
      expressionRegex: [/Error (.*) Cannot specify: inlineHelpText for platform event field/gm],
      tip: `Platform event fields do not accept help text: remove <inlineHelpText> from the field file of {1}`,
    },
    {
      name: "child-relationship-already-exists",
      label: "Child relationship name already used",
      examples: ["Error Invoice__c.Account__c There is already a Child Relationship named Invoices on Account."],
      expressionRegex: [/Error (.*) There is already a Child Relationship named (\S+) on (\w+)/gm],
      tip: `A deleted field of the target org still holds the relationship name {2} on {3}: deleted fields stay 15 days in the org.
- In the target org, open Setup -> Object Manager -> the object of the deleted field -> Deleted Fields, then Erase it
- Or give another <relationshipName> to {1}`,
    },
    {
      name: "unsupported-field-type-conversion",
      label: "Unsupported custom field type conversion",
      examples: ["Error Account.Code__c Unsupported custom field type conversion attempted."],
      expressionRegex: [/Error (.*) Unsupported custom field type conversion attempted/gm],
      tip: `Salesforce can not convert field {1} to its new type with a deployment.
- Change the type of {1} manually in the target org, if Setup allows this conversion
- Or create a new field with the new type, copy the data, then delete {1}`,
    },
    {
      name: "too-many-tracked-fields",
      label: "Too many fields with history tracking",
      examples: ["Error Account.Code__c exceeded the allowed number of fields to track on a given entity"],
      expressionRegex: [/Error (.*) exceeded the allowed number of fields to track/gm],
      tip: `The object of {1} tracks the history of more fields than allowed (20 per object, 60 with Field Audit Trail).
- Remove <trackHistory>true</trackHistory> from the fields that do not need it
- Fields tracked in the target org but not in your sources count too: untrack them in the target org`,
    },
    {
      name: "entity-null-in-search-settings",
      label: "Entity is null",
      examples: ["Error Search Entity is null or entity element's name is null"],
      expressionString: ["Entity is null or entity element's name is null"],
      tip: `An item of the deployment, often the Search Settings, refers to an object that is not in the target org (feature not enabled, or object not deployed yet).
- Deploy the object first, or enable its feature in the target org (Knowledge, Chat...)
- Or remove the <searchSettingsByObject> block of this object from Search.settings-meta.xml`,
    },
    {
      name: "custom-metadata-type-not-available",
      label: "Custom metadata type not available",
      examples: ['Error Setting.Default Custom metadata type "Setting__mdt" is not available in this organization'],
      expressionRegex: [/Error (.*) Custom metadata type "?([^"\s]+)"? is not available in this organization/gm],
      tip: `Records of {2} are deployed, but the custom metadata type {2} itself is not in the target org.
- Add the CustomObject {2} (folder objects/{2}) to your sources and package.xml
- Or deploy the type before its records`,
    },
    {
      name: "control-field-value-not-found",
      label: "Controlling field value not found",
      examples: ["Error Account.Sub_Region__c Control field value EMEA not found, valid values are APAC, AMER"],
      expressionRegex: [/Error (.*) Control field value (.*) not found, valid values are (.*)/gm],
      tip: `Dependent picklist {1} uses the controlling value {2}, which the controlling field does not have in the target org.
- Add the controlling field (or its StandardValueSet or GlobalValueSet) with value {2} to the deployment
- Or remove the <valueSettings> blocks of {2} from {1}`,
    },
    {
      name: "global-value-set-not-resolved-in-record-type",
      label: "Global value set of a record type not resolved",
      examples: ["Error Account.Partner Global value set Regions in record type Partner on the entity Account cannot be resolved"],
      expressionRegex: [/Error (.*) Global value set (.*) in record type (.*) on the entity (.*) cannot be resolved/gm],
      tip: `Record type {3} of {4} uses global value set {2}, which is not in the target org.
- Add the GlobalValueSet {2} to your sources and package.xml
- Or remove the values of {2} from record type {3}`,
    },
    {
      name: "dated-exchange-rates-roll-up",
      label: "Roll-up summary with dated exchange rates",
      examples: ["Error Account.Total_Amount__c One of the objects selected for your roll-up summary uses dated exchange rates and the other object does not"],
      expressionString: ["uses dated exchange rates and the other object does not"],
      tip: `With Advanced Currency Management, Salesforce refuses a roll-up summary of a currency field between an object with dated exchange rates (Opportunity...) and one without.
- Compute the total with a Flow or Apex instead of a roll-up summary
- Or disable Advanced Currency Management in the target org, if it is not needed`,
    },
    // Layouts, Lightning pages, applications and components
    {
      name: "layout-section-not-found",
      label: "Layout section not found",
      examples: ["Error Account-Account Layout Couldn't locate layout section: Details in layout Account-Account Layout"],
      expressionRegex: [/Error (.*) Couldn't locate layout section: (.*) in layout (.*)/gm],
      tip: `{1} refers to section {2} of layout {3}, which the target org does not have. With a managed package, the layout name may miss its namespace prefix.
- Check the name of {3}, namespace prefix included, in your sources and in the target org
- Or remove the reference to section {2} from {1}`,
    },
    {
      name: "highlights-panel-subset",
      label: "Highlights panel fields not in the layout",
      examples: ["Error Account-Account Layout Fields in highlights panel must be a subset of fields in detail section"],
      expressionRegex: [/Error (.*) Fields in highlights panel must be a subset of fields in detail section/gm],
      tip: `Layout {1} shows fields in its highlights panel that are not in its sections.
- Add those fields to a section of {1}
- Or remove them from the highlights panel of {1}`,
    },
    {
      name: "mini-layout-field-not-in-layout",
      label: "Mini layout field not in the layout",
      examples: ["Error Account-Account Layout miniLayoutField: Code__c is not present in the full layout"],
      expressionRegex: [/Error (.*) miniLayoutField: (.*) is not present in the full layout/gm],
      tip: `Layout {1} shows {2} in its mini layout (hover details), but {2} is not in its sections.
- Add {2} to a <layoutSections> block of {1}
- Or remove <fields>{2}</fields> from the <miniLayout> of {1}`,
    },
    {
      name: "whatid-in-related-content",
      label: "WhatId in a related content section",
      examples: ["Error Task-Task Layout Cannot use field:WhatId in RelatedContent section."],
      expressionRegex: [/Error (.*) Cannot use field:WhatId in RelatedContent section/gm],
      tip: `Layout {1} has a related content item on WhatId, often left by an expired package (Health Cloud, Financial Services Cloud).
- Remove the <relatedContentItems> block that uses WhatId from the <relatedContent> section of {1}`,
    },
    {
      name: "exclude-button-standard-action-unknown",
      label: "Hidden standard button unknown",
      examples: ["Error Account-Account Layout In field: excludeButtons, no such standard action:SmartFillEnrich"],
      expressionRegex: [/Error (.*) In field: excludeButtons, no such standard action:\s*(\w+)/gm],
      tip: `Layout {1} hides the standard button {2}, which does not exist in the target org (its feature is not enabled there).
- Remove <excludeButtons>{2}</excludeButtons> from {1}
- Or enable the feature that brings {2} in the target org`,
    },
    {
      name: "highlights-panel-action-not-validated",
      label: "Lightning page action not found",
      examples: ["Error Account_Record_Page Component [force:highlightsPanel] attribute [actionNames]: We couldn't validate Custom Action Account.Send_Invoice"],
      expressionRegex: [/Error (.*) Component \[force:highlightsPanel\] attribute \[actionNames\]: We couldn't validate Custom Action (\S+)/gm],
      tip: `Lightning page {1} shows action {2} in its highlights panel, but {2} is not in the target org.
- Add the QuickAction {2} to your sources and package.xml
- Or remove {2} from the actionNames of the highlights panel in {1}`,
    },
    {
      name: "flexipage-facet-not-used",
      label: "Lightning page region not used",
      examples: ["Error Account_Record_Page The facet Facet-1a2b3c is defined by a component in the FlexiPage but not actually used"],
      expressionRegex: [
        /Error (.*) The facet (\S+) is defined by a component in the FlexiPage but not actually used/gm,
        /Error (.*) Facet (\S+) is not used anywhere in the Lightning page definition/gm,
      ],
      tip: `Lightning page {1} holds region {2} that no component uses anymore, often after a merge.
- Remove the <flexiPageRegions> block named {2} from {1}, or put it back in the component property that used it
- Or open {1} in Lightning App Builder in the source org, save it, and retrieve it again`,
    },
    {
      name: "conditional-formatting-invalid-value",
      label: "Conditional formatting not found",
      examples: ["Error Account_Record_Page Revenue_Colors isn't a valid value for Conditional Formatting."],
      expressionRegex: [/Error (.*) (\S+) isn't a valid value for Conditional Formatting/gm],
      tip: `Lightning page {1} uses conditional formatting {2}, defined in a UiFormatSpecificationSet that is not in the target org.
- Add the UiFormatSpecificationSet {2} to your sources and package.xml, and deploy it with {1}`,
    },
    {
      name: "invalid-cross-reference-id",
      label: "Invalid cross reference id",
      examples: ["Error Sales_Console invalid cross reference id"],
      expressionRegex: [/Error (.*) invalid cross reference id/gmi],
      tip: `{1} refers to an item that is missing in the target org (a profile, a record type, a page...).
- Check the references of {1}, and add the missing items to the deployment
- For a CustomApplication, deploy the profiles named in its <profileActionOverrides> with it, or remove those blocks`,
    },
    {
      name: "workspace-mapping-tab-not-defined",
      label: "Console workspace mapping tab not defined",
      examples: ["Error Sales_Console The Invoice__c tab in the workspace mapping is not defined. Include the Invoice__c tab or remove the extra workspace mapping."],
      expressionRegex: [/Error (.*) The (\S+) tab in the workspace mapping is not defined/gm],
      tip: `Console app {1} maps tab {2} in its <workspaceConfig>, but {2} is not one of its tabs.
- Add <tabs>{2}</tabs> to {1}
- Or remove the <mappings> block of {2} from {1}`,
    },
    {
      name: "duplicate-profile-action-override",
      label: "Duplicate profile action override",
      examples: ["Error Sales_Console CustomApplication - You specified one or more duplicate ProfileActionOverride values."],
      expressionString: ["You specified one or more duplicate ProfileActionOverride values"],
      tip: `The application has the same <profileActionOverrides> block twice (same profile, page, form factor and record type), often after a merge.
- Remove the duplicate blocks from the application file`,
    },
    {
      name: "lwc-module-not-found",
      label: "Lightning component module not found",
      examples: ["Error invoiceList No MODULE named markup://c:invoiceRow found"],
      expressionRegex: [/Error (.*) No MODULE named markup:\/\/(\S+) found/gm],
      tip: `Component {1} uses {2}, which is not in the target org.
- Add the component {2} to your sources and package.xml
- Or fix the import or the tag in {1}, and check the case of the name`,
    },
    {
      name: "lwc-apex-action-not-found",
      label: "Apex action of a Lightning component not found",
      examples: ["Error invoiceList Unable to find Apex action class referenced as 'InvoiceController'."],
      expressionRegex: [/Error (.*) Unable to find Apex action (class|method) referenced as '([^']+)'/gm],
      tip: `Component {1} calls Apex {2} {3}, which is not in the target org, or is not callable from a component.
- Add the Apex class to your sources and package.xml
- Check that the method is static and @AuraEnabled, in a public or global class
- Check the import in {1}: @salesforce/apex/ClassName.methodName`,
    },
    {
      name: "connected-app-consumer-key",
      label: "Connected App consumer key can not be written",
      examples: ["Error My_Integration Connected apps must have a unique 'consumerKey', and once set this value is not writable."],
      expressionString: ["Connected apps must have a unique 'consumerKey'"],
      tip: `Each org generates the consumer key of its Connected Apps, and a deployment can not overwrite it.
- Remove <consumerKey> from the .connectedApp-meta.xml file
- A new Connected App gets a key in the target org, an existing one keeps its own`,
    },
    // Flows, approval processes and automation
    {
      name: "flow-action-not-found",
      label: "Flow action not found",
      examples: ["Error Invoice_Flow Send_Invoice (Action) - We can't find an action with the name and action type that you specified."],
      expressionRegex: [/Error (\S+) (.*)We can't find an action with the name and action type that you specified/gm],
      tip: `Flow {1} calls an action (invocable Apex, prompt template, quick action...) that is not in the target org.
- Add the called item to your sources and package.xml, so it is deployed with the flow
- Check that its name and type in the flow match the item`,
    },
    {
      name: "flow-invalid-apex-class-type",
      label: "Flow Apex-defined type not valid",
      examples: ['Error Invoice_Flow InvoiceData - "apexClass" is invalid. Provide the API name of an Apex class that includes an Apex data type supported in flows.'],
      expressionString: ['"apexClass" is invalid. Provide the API name of an Apex class that includes an Apex data type supported in flows'],
      tip: `A variable of the flow uses an Apex-defined type whose class is not in the target org, or has no property the flow can use.
- Add the Apex class to the deployment
- Check that the properties the flow uses are @AuraEnabled, with types supported in flows`,
    },
    {
      name: "flow-definition-invalid-version",
      label: "Flow definition version not found",
      examples: ["Error Invoice_Flow Invalid version number 4"],
      expressionRegex: [/Error (.*) Invalid version number (\S+)/gm],
      tip: `FlowDefinition {1} activates version {2}, which the target org does not have.
- Deploy the Flow itself (its .flow-meta.xml file), not only its FlowDefinition
- The activation of a flow is its <status>: remove the FlowDefinition from your sources and package.xml`,
    },
    {
      name: "field-referenced-by-flow-version",
      label: "Field referenced by a Flow version",
      context: "destructiveChange",
      replaces: ["can-not-delete-custom-field"],
      examples: ["Error Account.Old_Field__c This custom field is referenced elsewhere in salesforce.com. : Flow Version - Account_Update"],
      expressionRegex: [/Error (.*) This custom field is referenced elsewhere in salesforce.com. : Flow Version - (.*)/gm],
      tip: `Field {1} is still used by a version of flow {2} in the target org, even an inactive one.
- Remove {1} from the flow in your sources, deploy, then delete the field in a later deployment
- Delete the old versions of {2} that use {1} in the target org (sf hardis:org:purge:flow)`,
    },
    {
      name: "flow-schedule-day-of-month",
      label: "Flow schedule day of month not accepted",
      replaces: ["error-parsing-file"],
      examples: ["Error Invoice_Reminder Error parsing file: Element {http://soap.sforce.com/2006/04/metadata}dayOfMonthToRun invalid at this location in type FlowSchedule"],
      expressionString: ["dayOfMonthToRun invalid at this location in type FlowSchedule"],
      tip: `The schedule of the flow has <dayOfMonthToRun>, which only a monthly schedule accepts, or which the API version of the target org does not know yet.
- Remove <dayOfMonthToRun> from the <schedule> of the flow, or set its <frequency> to a monthly schedule
- If the source org runs a newer Salesforce release than the target org, wait for the target org upgrade`,
    },
    {
      name: "flow-filter-logic-undefined",
      label: "Flow filter logic references an undefined filter",
      examples: ["Error Invoice_Flow Invalid condition logic: The filter logic references an undefined filter: 3"],
      expressionRegex: [/Error (.*) Invalid condition logic: The filter logic references an undefined filter: (\S+)/gm],
      tip: `In flow {1}, a filter logic (like 1 AND 2) names condition {2}, which does not exist, often after a merge.
- Fix the <filterLogic> or <conditionLogic> of the element, so it only names its existing conditions`,
    },
    {
      name: "flow-screen-component-property-not-supported",
      label: "Flow screen property not supported",
      examples: ['Error Invoice_Flow Customer_Name (Screen Component) inputsOnNextNavToAssocScrn isn\'t supported for field Type "InputField"'],
      expressionRegex: [/Error (\S+) (.*) (\w+) isn't supported for field Type "(\w+)"/gm],
      tip: `In flow {1}, a screen component of type {4} has property {3}, which this type does not accept.
- Remove {3} from that screen field in the flow file`,
    },
    {
      name: "flow-translation-element-missing",
      label: "Flow translation references a missing element",
      examples: ["Error fr The translation for the 'Invoice_Flow' flow references the Old_Screen screen, which isn't available in the flow."],
      expressionRegex: [/Error (.*) The translation for the (.*) flow references the (.*), which isn't available in the flow/gm],
      tip: `Translation {1} translates {3}, which flow {2} does not have anymore.
- Remove the block of {3} from the translation files of {2}
- Or retrieve the translations of {2} again from the source org`,
    },
    {
      name: "flow-send-email-value",
      label: "Flow Send Email action value missing",
      examples: ["Error Invoice_Flow Flow Action Error: The value in Send_Invoice_Email is either missing or contains multiple fields"],
      expressionRegex: [/Error (.*) The value in (\S+) is either missing or contains multiple fields/gm],
      tip: `In flow {1}, an input of the Send Email action {2} needs exactly one value.
- Fix the inputs of {2} in the flow so each one gets a single value`,
    },
    {
      name: "approval-process-no-step",
      label: "Approval process without step",
      examples: ["Error Invoice__c.Invoice_Approval An approval process can't be active until it has at least one approval step."],
      expressionString: ["An approval process can't be active until it has at least one approval step"],
      tip: `The approval process is deployed active without any step, often because its steps changed while it was active.
- Deploy it with <active>false</active>, then activate it in the target org
- To change the steps of an active process, clone it into a new process, and deactivate the old one`,
    },
    {
      name: "approval-process-steps-locked",
      label: "Approval process steps can not change",
      examples: ["Error Invoice__c.Invoice_Approval Once an approval process has been activated, you cannot add or remove steps. Please create a new approval process from this one for modification."],
      expressionString: ["Once an approval process has been activated, you cannot add or remove steps"],
      tip: `An approval process that has been active keeps its steps forever.
- Create a new approval process from this one (Clone in Setup -> Approval Processes) with a new name, and deploy it
- Deactivate the old process in the target org once the new one is active`,
    },
    {
      name: "approval-process-pending-records",
      label: "Approval process with pending records",
      context: "destructiveChange",
      examples: ["Error Invoice__c.Invoice_Approval You can't delete this approval process because records were submitted for approval and haven't completed the process"],
      expressionString: ["You can't delete this approval process because records were submitted for approval"],
      tip: `Records are still waiting in this approval process in the target org.
- Approve, reject or recall the pending records in the target org
- Then deploy the deletion again`,
    },
    {
      name: "approval-process-previous-approver",
      label: "Approval process previous approver type",
      examples: ["Error Invoice__c.Invoice_Approval The approver null has an invalid type. Replace PreviousApprover with a valid enumeration value"],
      expressionString: ["Replace PreviousApprover with a valid enumeration value"],
      tip: `A step of the approval process uses the approver type PreviousApprover, which the Metadata API can not deploy.
- Change the <type> of that approver in the approval process file (queue, user, relatedUserField...)
- Or remove it, deploy, then set the approver manually in the target org`,
    },
    {
      name: "cannot-create-active-component",
      label: "Can not create an active component",
      examples: ["Error Invoice_Assignment You can't create a Assignment Rule with an active status."],
      expressionRegex: [/Error (.*) You can't create an? (.*) with an active status/gm],
      tip: `{1} is a new {2}, and Salesforce does not create it already active.
- Deploy {1} inactive first, then activate it in the target org
- Next deployments can keep it active, once it exists in the target org`,
    },
    // Apex compilation
    {
      name: "no-such-column-on-entity",
      label: "No such column on entity",
      examples: ["Error InvoiceService No such column 'Amount__c' on entity 'Invoice__c'. If you are attempting to use a custom field, be sure to append the '__c' after the custom field name."],
      expressionRegex: [/Error (.*) No such column '(\w+)' on entity '(\w+)'/gm],
      tip: `Apex {1} queries field {2} of {3}, which the target org does not have.
- Add field {3}.{2} to your sources and package.xml
- Check the API name: __c suffix, namespace prefix
- If {2} is a standard field, enable the feature that brings it in the target org`,
    },
    {
      name: "sobject-type-not-supported",
      label: "sObject type not supported",
      examples: ["Error InvoiceService sObject type 'Invoice__c' is not supported."],
      expressionRegex: [/Error (.*) sObject type '(\w+)' is not supported/gm],
      tip: `Apex {1} uses object {2}, which the target org does not have, or that the deployment user can not access.
- Add the object {2} to your sources and package.xml
- Check the API name: __c suffix, namespace prefix
- If {2} is a standard object, enable the feature that brings it in the target org`,
    },
    {
      name: "method-does-not-exist",
      label: "Method does not exist or incorrect signature",
      examples: ["Error InvoiceService Method does not exist or incorrect signature: void send(Invoice__c) from the type InvoiceMailer (12:20)"],
      expressionRegex: [/Error (.*) Method does not exist or incorrect signature: (.*)/gm],
      tip: `{1} calls {2}, which does not exist with these parameter types in the target org.
- Add the Apex class that holds the method to the deployment, so its new version is deployed with {1}
- Check the parameter types and the visibility (public, global) of the method`,
    },
    {
      name: "field-not-writeable",
      label: "Field is not writeable",
      examples: ["Error InvoiceService Field is not writeable: Invoice__c.Total__c (18:12)"],
      expressionRegex: [/Error (.*) Field is not writeable: (\S+)/gm],
      tip: `{1} assigns {2}, which can not be written: formula, roll-up summary, auto number or system field.
- Remove the assignment of {2}, or write another field
- If {2} became a formula in your sources, deploy the Apex change with it`,
    },
    // Experience Cloud
    {
      name: "custom-site-not-found",
      label: "Experience site not found",
      examples: ["Error Partners In field: Site - no CustomSite named Partners1 found"],
      expressionRegex: [/Error (.*) In field: Site - no CustomSite named (.*) found/gm],
      tip: `{1} refers to site {2}, which is not in the target org.
- Deploy the CustomSite {2} with the Network and the ExperienceBundle (or DigitalExperienceBundle) of the site
- Check <urlPathPrefix> of the site: only letters and digits`,
    },
    {
      name: "network-not-found",
      label: "Experience network not found",
      examples: ["Error Partners In field: Network - no Network named Partners found"],
      expressionRegex: [/Error (.*) In field: Network - no Network named (.*) found/gm],
      tip: `{1} refers to the Experience Cloud site {2}, which is not in the target org.
- Deploy the Network {2} with its CustomSite and ExperienceBundle (or DigitalExperienceBundle)
- Or create the site in the target org first, with the same name and URL`,
    },
    {
      name: "default-web-address-alphanumeric",
      label: "Experience site web address must be alphanumeric",
      examples: ["Error Partners The Default Web Address must be alphanumeric."],
      expressionString: ["The Default Web Address must be alphanumeric"],
      tip: `The URL of the Experience Cloud site holds other characters than letters and digits.
- Remove the other characters from <urlPathPrefix> in the CustomSite and Network files of the site`,
    },
    {
      name: "url-path-prefix-invalid",
      label: "Experience site URL path prefix not valid",
      examples: ["Error Partners The value for urlPathPrefix in DigitalExperienceConfig isn't valid. Check the value and try again."],
      expressionRegex: [/Error (.*) The value for urlPathPrefix in (\w+) isn't valid/gm],
      tip: `The URL path prefix of site {1} in {2} is not accepted by the target org: wrong characters, or already used by another site.
- Use a prefix made of letters and digits, unique in the target org
- If the package holds Site.com items (SiteDotCom) of the site, remove them from the deployment`,
    },
    {
      name: "experience-bundle-not-enabled-for-aura",
      label: "ExperienceBundle Metadata API not enabled",
      examples: ["Error Partners1 Partners1 wasn't deployed because ExperienceBundle isn't enabled for Aura sites."],
      expressionRegex: [/Error (.*) wasn't deployed because ExperienceBundle isn't enabled for Aura sites/gm],
      tip: `The ExperienceBundle Metadata API is not enabled for Aura sites in the target org.
- In the target org (and in the source org before retrieving), go to Setup -> Digital Experiences -> Settings and check "Enable ExperienceBundle Metadata API"
- Then run the job again`,
    },
    {
      name: "experience-theme-id-invalid",
      label: "Experience site theme not found",
      examples: ["Error Partners1 The currentThemeId property in config/partners.json is null or points to a non-theme component."],
      expressionRegex: [/Error (.*) The currentThemeId property in (\S+) is null or points to a non-theme component/gm],
      tip: `File {2} of site {1} refers to a theme that is not in the deployment.
- Set currentThemeId in {2} to the id of a theme of the site, from the themes folder of the bundle
- Or retrieve the whole site again from the source org`,
    },
    {
      name: "navigation-menu-not-found",
      label: "Experience navigation menu not found",
      examples: ["Error Partners1 The navigation menu `Default_Navigation` doesn't exist.."],
      expressionRegex: [/Error (.*) The navigation menu `?([^`]+?)`? doesn't exist/gm],
      tip: `Site {1} uses navigation menu {2}, whose name is not the same in the target org (the developer names of menus get a suffix in each org).
- Query NavigationLinkSet in the target org to find the developer name of the menu
- Update the navigation menu name in the files of site {1}, or deploy the NavigationMenu {2} with the site`,
    },
    {
      name: "experience-component-attributes-invalid",
      label: "Experience component attribute not valid",
      examples: ["Error Partners1 We couldn't validate componentAttributes in views/home.json for component 6c4e5a1b. Error: attribute [navigationMenuEditorRefresh]: invalid value"],
      expressionRegex: [/Error (.*) We couldn't validate (\S+) in (\S+\.json) for component (\S+)/gm],
      tip: `Property {2} of component {4} in {3} is not accepted by the target org, often because it points to an item of the source org (navigation menu, record, page).
- Remove or fix the line of {2} in {3}, deploy, then set the value again in Experience Builder of the target org
- Check that the items the component uses are deployed with the site`,
    },
    {
      name: "experience-component-name-invalid",
      label: "Experience component name not valid",
      examples: ["Error Partners1 Component names can only contain alphanumeric characters, hyphens, colons, and underscores. Correct label in views/home.json and try again."],
      expressionRegex: [/Error (.*) Component names can only contain alphanumeric characters, hyphens, colons, and underscores. Correct label in (\S+) and try again/gm],
      tip: `A component label in {2} of site {1} holds characters a component name does not accept.
- Fix the label in {2}: letters, digits, hyphens, colons and underscores only`,
    },
    {
      name: "experience-translation-variant-component-missing",
      label: "Experience translation of a missing component",
      examples: ["Error Partners1 The component 6c4e5a1b can't be included in the translation variant because it doesn't exist in the primary content."],
      expressionRegex: [/Error (.*) The component (\S+) can't be included in the translation variant because it doesn't exist in the primary content/gm],
      tip: `A translation of site {1} holds component {2}, which the page itself does not have anymore.
- Remove the entry of {2} from the translation file of the page, then deploy again`,
    },
    // Agentforce and generative AI
    {
      name: "bot-type-cannot-be-updated",
      label: "Agent type can not be updated",
      examples: ["Error Customer_Agent BotType can't be updated"],
      expressionRegex: [/Error (.*) BotType can't be updated/gm],
      tip: `Agent {1} is already in the target org with another type, or its committed version is deployed again.
- Deploy a new version of the agent instead of overwriting the committed one
- See ${CONSTANTS.DOC_URL_ROOT}/salesforce-ci-cd-agentforce-agents/`,
    },
    {
      name: "not-available-for-this-api-version",
      label: "Not available for deploy for this API version",
      examples: ["Error Customer_Agent Not available for deploy for this API version"],
      expressionRegex: [/Error (.*) Not available for deploy for this API version/gm],
      tip: `{1} has a metadata type that this API version can not deploy anymore (for example GenAiPlanner, replaced by GenAiPlannerBundle from API 64).
- Retrieve {1} again with its new type, and remove the files and package.xml entries of the old type
- Or deploy with an API version that still supports the old type`,
    },
    {
      name: "prompt-template-data-provider",
      label: "Prompt template data provider not accessible",
      examples: ["Error Invoice_Summary Failure to create template: 0hfAa000000AbCd, Caused by: [We couldn't validate the prompt template because something went wrong. Error while executing the following data provider. Data provider id is not accessible]"],
      expressionString: ["Data provider id is not accessible"],
      tip: `The prompt template uses a data provider (Flow, Apex, related list...) that the target org does not have, or that the deployment user can not run.
- Deploy the Flow or Apex class of the data provider before the prompt template
- Give the deployment user access to it`,
    },
    // Translations
    {
      name: "standard-object-translation-cannot-be-deleted",
      label: "Standard object translation can not be deleted",
      context: "destructiveChange",
      examples: ["Error Account-fr The CustomObjectTranslation called Account-fr is standard and cannot be deleted"],
      expressionRegex: [/Error (.*) The CustomObjectTranslation called (.*) is standard and cannot be deleted/gm],
      tip: `The translation {2} of a standard object can not be deleted.
- Remove {2} from destructiveChanges.xml
- To stop translating it, disable the language in the Translation Workbench of the target org`,
    },
    // Deployment level errors
    {
      name: "unknown-exception-gack",
      label: "Salesforce internal error",
      appliesTo: ["component", "deployment"],
      examples: ["UNKNOWN_EXCEPTION: An unexpected error occurred. Please include this ErrorId if you contact support: 1234567890-12345 (-1234567890)"],
      expressionString: ["An unexpected error occurred. Please include this ErrorId"],
      tip: `Salesforce failed internally: the message does not say what is wrong.
- Run the job again, it is sometimes temporary
- Deploy the failing items alone, or split the deployment by metadata type, to find which item causes it
- If it goes on, open a Salesforce support case with the ErrorId`,
    },
    {
      name: "already-in-process",
      label: "Another deployment is in progress",
      appliesTo: ["deployment"],
      examples: ["Deployment failed (ALREADY_IN_PROCESS)"],
      expressionString: ["ALREADY_IN_PROCESS"],
      tip: `Another deployment or setup change is running in the target org.
- Wait for it to finish (Setup -> Deployment Status), then run the job again`,
    },
    {
      name: "request-too-large",
      label: "Deployment too large",
      appliesTo: ["deployment"],
      examples: ["Maximum size of request reached. Maximum size of request is 52428800 bytes."],
      expressionString: ["Maximum size of request reached", "52428800 bytes"],
      tip: `The deployment is larger than what the Metadata API accepts (about 39 MB zipped).
- Check that no unwanted files are deployed (.forceignore, large static resources, documents)
- Split the deployment in smaller ones`,
    },
    {
      name: "deploy-retry-limit",
      label: "Deployment retry limit exceeded",
      appliesTo: ["deployment"],
      examples: ["LIMIT_EXCEEDED: Try deploying again. Your deployment exceeded its maximum retry limit. If you keep seeing this error, please contact Salesforce Customer Support."],
      expressionString: ["Your deployment exceeded its maximum retry limit"],
      tip: `Several deployments or validations ran against the target org at the same time.
- Run them one after the other, then run the job again
- If it goes on, contact Salesforce support`,
    },
    {
      name: "no-test-run-in-production",
      label: "NoTestRun not allowed in production",
      appliesTo: ["deployment"],
      examples: ["INVALID_OPERATION: testLevel of NoTestRun cannot be used in production organizations"],
      expressionString: ["testLevel of NoTestRun cannot be used in production organizations"],
      tip: `A deployment to a production org always runs Apex tests.
- Use test level RunLocalTests (the default) or RunSpecifiedTests: check testLevel in the .sfdx-hardis.yml of the branch`,
    },
    {
      name: "invalid-session-id",
      label: "Invalid session id",
      appliesTo: ["component", "deployment"],
      examples: ["INVALID_SESSION_ID: Session expired or invalid"],
      expressionString: ["INVALID_SESSION_ID"],
      tip: `The session to the target org expired or was revoked.
- Locally, authenticate again with "Select another org" from the Status panel (or sf hardis:org:select)
- In CI/CD, check the authentication variables of the branch (SFDX_CLIENT_ID_<branch>, SFDX_CLIENT_KEY_<branch>), and that the deployment user is still active`,
    },
    // Apex test failures
    {
      name: "test-mixed-dml",
      label: "Test failure: mixed DML operation",
      appliesTo: ["test"],
      examples: ["System.DmlException: Insert failed. First exception on row 0; first error: MIXED_DML_OPERATION, DML operation on setup object is not permitted after you have updated a non-setup object (or vice versa): User, original object: Account: []"],
      expressionString: ["MIXED_DML_OPERATION"],
      tip: `The test inserts or updates a setup object (User, Group, PermissionSetAssignment...) and another object in the same transaction.
- Wrap the DML of the setup objects in System.runAs(new User(Id = UserInfo.getUserId())) { ... }
- Or create them in a @TestSetup method`,
    },
    {
      name: "test-unable-to-lock-row",
      label: "Test failure: unable to lock row",
      appliesTo: ["test"],
      examples: ["System.DmlException: Update failed. First exception on row 0 with id 001Aa000000AbCdEFG; first error: UNABLE_TO_LOCK_ROW, unable to obtain exclusive access to this record: []"],
      expressionString: ["UNABLE_TO_LOCK_ROW"],
      tip: `Another test or job updated the same record at the same time.
- Mark the test class with @isTest(isParallel=false), or disable parallel Apex testing in the target org (Setup -> Apex Test Execution -> Options)
- Create the test data in each test, instead of using existing records`,
    },
    {
      name: "test-too-many-soql",
      label: "Test failure: too many SOQL queries",
      appliesTo: ["test"],
      examples: ["System.LimitException: Too many SOQL queries: 101"],
      expressionString: ["Too many SOQL queries: 101"],
      tip: `The tested code runs more than 100 SOQL queries in one transaction, usually a query inside a loop, or a trigger that runs again and again.
- Move the queries out of the loops, and query once for all the records
- Stop the recursion of triggers with a static flag
- In the test, call the tested code between Test.startTest() and Test.stopTest() to get fresh limits`,
    },
    {
      name: "test-validation-rule",
      label: "Test failure: validation rule",
      appliesTo: ["test"],
      examples: ["System.DmlException: Insert failed. First exception on row 0; first error: FIELD_CUSTOM_VALIDATION_EXCEPTION, Invoice date is required: [Invoice_Date__c]"],
      expressionRegex: [/FIELD_CUSTOM_VALIDATION_EXCEPTION, ([^:\n]*)/gm],
      tip: `A validation rule of the target org refuses the test data: {1}
- Fill the test data so it passes the validation rule
- Create the test data with a test data factory shared by the test classes, so one fix covers them all`,
    },
    {
      name: "test-required-field-missing",
      label: "Test failure: required field missing",
      appliesTo: ["test"],
      examples: ["System.DmlException: Insert failed. First exception on row 0; first error: REQUIRED_FIELD_MISSING, Required fields are missing: [Invoice_Date__c]: [Invoice_Date__c]"],
      expressionRegex: [/REQUIRED_FIELD_MISSING, Required fields are missing: \[([^\]]*)\]/gm],
      tip: `The test data misses fields required in the target org: {1}
- Set {1} in the test data`,
    },
    {
      name: "test-duplicates-detected",
      label: "Test failure: duplicates detected",
      appliesTo: ["test"],
      examples: ["System.DmlException: Insert failed. First exception on row 0; first error: DUPLICATES_DETECTED, Use one of these records?: []"],
      expressionString: ["DUPLICATES_DETECTED"],
      tip: `A duplicate rule of the target org blocks the test data.
- Make the test data unique (names, emails, phone numbers...)
- Or insert it with Database.DMLOptions, with DuplicateRuleHeader.allowSave = true`,
    },
    {
      name: "test-flow-trigger-failure",
      label: "Test failure: flow error",
      appliesTo: ["test"],
      examples: ["System.DmlException: Insert failed. First exception on row 0; first error: CANNOT_EXECUTE_FLOW_TRIGGER, We can't save this record because the \"Invoice Update\" process failed. Give your Salesforce admin these details."],
      expressionString: ["CANNOT_EXECUTE_FLOW_TRIGGER"],
      tip: `A flow of the target org failed on the test data. The rest of the message names the flow and its error.
- Fix the test data so the flow can run, or fix the flow
- Check that the flow and the fields it uses are deployed with the test`,
    },
    {
      name: "XML item appears more than once",
      label: "XML item appears more than once",
      examples: ["Error Account.Status__c Field:Name, value:Closed appears more than once"],
      expressionRegex: [/Error (.*) Field:(.*), value:(.*) appears more than once/gm],
      tip: `You probably made an error while merging conflicts
Look for {3} in the XML of {1}
If you see two {2} XML blocks with {3}, please decide which one you keep and remove the other one`,
    },
  ];
}

// Duplicate label: the sources hold the value with its new API name and the label of the error.
// The old API name exists only in the target org, so the user still replaces OLD_API_NAME.
async function resolvePicklistValueRename(filled: any, values: string[], groups: string[]) {
  const componentName = values[1];
  // The raw group: a label may hold quotes, that the placeholders drop. The text log can add the
  // position of the error (3:13) and the border of its table after the label.
  const label = (groups[2] || "").replace(/\s*│.*$/, "").replace(/\s*\(\d+:\d+\)\s*$/, "").trim();
  const { findPicklistValueByLabel } = await import("./picklistSourceUtils.js");
  const found = await findPicklistValueByLabel(componentName, label);
  if (found) {
    return {
      label: `Rename picklist value ${found.label} of ${found.metadataFullName} to ${found.apiName}`,
      parameters: renamedParameters(filled.parameters, { metadataType: found.metadataType, metadataFullName: found.metadataFullName, newApiName: found.apiName }),
      toComplete: ["OLD_API_NAME"],
    };
  }
  if (componentName.includes(".")) {
    // Object.Field: a field, whose value set the sources do not have
    return {
      parameters: renamedParameters(filled.parameters, { metadataType: "CustomField" }),
      toComplete: ["OLD_API_NAME", "NEW_API_NAME"],
    };
  }
  return null;
}

function renamedParameters(parameters: any, values: Record<string, string>) {
  const picklistValue = { ...parameters.config.picklistValues[0], ...values };
  return { ...parameters, config: { ...parameters.config, picklistValues: [picklistValue] } };
}
