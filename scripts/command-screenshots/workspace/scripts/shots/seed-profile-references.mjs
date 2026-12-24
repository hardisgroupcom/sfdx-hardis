// Before the screenshot of hardis:project:audit:profile-references: the Helios Crew Profile as a
// retrieve from an org with Salesforce CPQ gives it, with what is left of deleted components, and a
// new field of the project that is not deployed yet.
import fs from 'fs';
import path from 'path';

const defaultDir = path.join('force-app', 'main', 'default');

fs.writeFileSync(
  path.join(defaultDir, 'objects', 'Installation__c', 'fields', 'Warranty_End_Date__c.field-meta.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<CustomField xmlns="http://soap.sforce.com/2006/04/metadata">
    <fullName>Warranty_End_Date__c</fullName>
    <label>Warranty End Date</label>
    <required>false</required>
    <type>Date</type>
</CustomField>
`
);

const fields = [
  'Account.Phone',
  'Account.SBQQ__TaxExempt__c',
  'Installation__c.Install_Date__c',
  'Installation__c.Legacy_Crew_Code__c',
  'Installation__c.Warranty_End_Date__c',
  'Opportunity.SBQQ__Contracted__c',
  'Opportunity.SBQQ__PrimaryQuote__c',
  'Panel_Batch__c.Quantity__c',
  'Panel_Batch__c.Supplier_Rating__c',
];
const entries = [
  ...['InstallationScheduler', 'CrewRotationService'].map(
    (name) => `<classAccesses><apexClass>${name}</apexClass><enabled>true</enabled></classAccesses>`
  ),
  ...fields.map(
    (name) => `<fieldPermissions><editable>false</editable><field>${name}</field><readable>true</readable></fieldPermissions>`
  ),
  '<layoutAssignments><layout>SBQQ__Quote__c-SBQQ__CPQ Quote Layout</layout></layoutAssignments>',
  ...['Installation__c', 'SBQQ__Quote__c'].map(
    (name) => `<objectPermissions><allowRead>true</allowRead><object>${name}</object></objectPermissions>`
  ),
  '<pageAccesses><apexPage>SBQQ__SB</apexPage><enabled>true</enabled></pageAccesses>',
  '<tabVisibilities><tab>SBQQ__Quote__c</tab><visibility>DefaultOn</visibility></tabVisibilities>',
];

const profileFile = path.join(defaultDir, 'profiles', 'Helios Crew.profile-meta.xml');
const profile = fs.readFileSync(profileFile, 'utf8');
fs.writeFileSync(profileFile, profile.replace('</Profile>', `${entries.map((entry) => `    ${entry}\n`).join('')}</Profile>`));
