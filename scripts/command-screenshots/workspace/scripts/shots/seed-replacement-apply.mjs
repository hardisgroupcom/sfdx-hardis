// Before the screenshot of hardis:project:replacement:apply: sources retrieved from an older sandbox,
// with a Lightning Experience setting and user permissions Salesforce dropped since, so the command
// has fixes for every org to write. More than 20 files change, so the command writes its report.
import fs from 'fs';
import path from 'path';

const defaultDir = path.join('force-app', 'main', 'default');

const settingsDir = path.join(defaultDir, 'settings');
fs.mkdirSync(settingsDir, { recursive: true });
fs.writeFileSync(
  path.join(settingsDir, 'LightningExperience.settings-meta.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<LightningExperienceSettings xmlns="http://soap.sforce.com/2006/04/metadata">
    <enableAuraSecStaticResCRUCPref>true</enableAuraSecStaticResCRUCPref>
    <enableS1DesktopEnabled>true</enableS1DesktopEnabled>
</LightningExperienceSettings>
`
);

// One permission set per regional installer team, each with a permission Salesforce dropped
const regions = [
  'Alsace', 'Aquitaine', 'Auvergne', 'Bourgogne', 'Bretagne', 'Centre', 'Champagne', 'Corse',
  'Franche_Comte', 'Ile_de_France', 'Languedoc', 'Limousin', 'Lorraine', 'Midi_Pyrenees',
  'Nord', 'Normandie', 'Pays_de_la_Loire', 'Picardie', 'Poitou', 'Provence', 'Rhone_Alpes',
];
const droppedPermissions = ['AutomatedDealTracking', 'ViewFlowUsageAndFlowEventData', 'AllowObjectDetection'];
const permissionSetsDir = path.join(defaultDir, 'permissionsets');
fs.mkdirSync(permissionSetsDir, { recursive: true });
regions.forEach((region, index) => {
  fs.writeFileSync(
    path.join(permissionSetsDir, `Helios_Installers_${region}.permissionset-meta.xml`),
    `<?xml version="1.0" encoding="UTF-8"?>
<PermissionSet xmlns="http://soap.sforce.com/2006/04/metadata">
    <hasActivationRequired>false</hasActivationRequired>
    <label>Helios Installers ${region.replace(/_/g, ' ')}</label>
    <userPermissions>
        <enabled>true</enabled>
        <name>${droppedPermissions[index % droppedPermissions.length]}</name>
    </userPermissions>
    <userPermissions>
        <enabled>true</enabled>
        <name>ViewSetup</name>
    </userPermissions>
</PermissionSet>
`
  );
});
