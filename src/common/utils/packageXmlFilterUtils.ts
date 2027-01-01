// Filtering of package.xml files, and merge of their lists.
import c from 'chalk';
import fs from './fsUtils.js';
import { buildXmlString, parseXmlString, writeXmlFile } from './xmlUtils.js';
import { t } from './i18n.js';
import { uxLog } from './uxLog.js';

// Can be used to merge 2 package.xml content
export function mergeObjectPropertyLists(obj1: any, obj2: any, options: { sort: true }) {
  for (const key of Object.keys(obj2)) {
    if (obj1[key]) {
      obj1[key].push(...obj2[key]);
    } else {
      obj1[key] = obj2[key];
    }
    obj1[key] = [...new Set(obj1[key])]; // Make list unique
    if (options.sort) {
      obj1[key].sort();
    }
  }
  return obj1;
}

// Can be used to merge 2 package.xml content
export function removeObjectPropertyLists(obj1: any, objToRemove: any) {
  for (const key of Object.keys(objToRemove)) {
    if (obj1[key]) {
      const itemsToRemove = objToRemove[key];
      obj1[key] = obj1[key].filter((item) => !itemsToRemove.includes(item));
    }
  }
  return obj1;
}

// Filter package XML
export async function filterPackageXml(
  packageXmlFile: string,
  packageXmlFileOut: string,
  options: any = {
    keepOnlyNamespaces: [],
    removeNamespaces: [],
    removeMetadatas: [],
    removeStandard: false,
    removeFromPackageXmlFile: null,
    updateApiVersion: null,
  }
): Promise<{ updated: boolean; message: string }> {
  let updated = false;
  let message = `[sfdx-hardis] ${packageXmlFileOut} not updated`;
  const initialFileContent = await fs.readFile(packageXmlFile);
  const manifest = parseXmlString(initialFileContent.toString());

  // Keep only namespaces
  if ((options.keepOnlyNamespaces || []).length > 0) {
    uxLog("log", this, c.grey(t('keepingItemsFromNamespaces', { options: options.keepOnlyNamespaces.join(',') })));
    manifest.Package.types = manifest.Package.types.map((type: any) => {
      type.members = type.members.filter((member: string) => {
        const containsNamespace = options.keepOnlyNamespaces.filter((ns: string) => member.startsWith(ns) || member.includes(`${ns}__`)).length > 0;
        if (containsNamespace) {
          return true;
        }
        return false;
      });
      return type;
    });
  }

  // Remove namespaces
  if ((options.removeNamespaces || []).length > 0) {
    uxLog("log", this, c.grey(t('removingItemsFromNamespaces', { options: options.removeNamespaces.join(',') })));
    manifest.Package.types = manifest.Package.types.map((type: any) => {
      type.members = type.members.filter((member: string) => {
        const startsWithNamespace = options.removeNamespaces.filter((ns: string) => member.startsWith(ns + '__')).length > 0;
        if (startsWithNamespace) {
          const splits = member.split('.');
          if (
            splits.length === 2 &&
            (((splits[1].match(/__/g) || []).length == 1 && splits[1].endsWith('__c')) ||
              (splits[1].match(/__/g) || []).length == 0)
          ) {
            // Keep ns__object__c.field__c and ns__object.stuff
            return true;
          }
          // Do not keep ns__object__c.ns__field__c or ns__object__c.ns__stuff
          return false;
        }
        return true;
      });
      return type;
    });
  }
  // Remove from other packageXml file
  if (options.removeFromPackageXmlFile) {
    const destructiveFileContent = await fs.readFile(options.removeFromPackageXmlFile);
    const destructiveManifest = parseXmlString(destructiveFileContent.toString());
    manifest.Package.types = manifest.Package.types
      .map((type: any) => {
        const destructiveTypes = destructiveManifest.Package.types.filter((destructiveType: any) => {
          return destructiveType.name[0] === type.name[0];
        });
        if (destructiveTypes.length > 0) {
          type.members = type.members.filter((member: string) => {
            return shouldRetainMember(destructiveTypes[0].members, member);
          });
        }
        return type;
      })
      .filter((type: any) => {
        // Remove types with wildcard
        const wildcardDestructiveTypes = destructiveManifest.Package.types.filter((destructiveType: any) => {
          return (
            destructiveType.name[0] === type.name[0] &&
            destructiveType.members.length === 1 &&
            destructiveType.members[0] === '*'
          );
        });
        if (wildcardDestructiveTypes.length > 0) {
          uxLog("log", this, c.grey(t('removedType', { type: type.name[0] })));
        }
        return wildcardDestructiveTypes.length === 0;
      });
  }
  // Remove standard objects
  if (options.removeStandard) {
    const customFields: Array<string> = manifest.Package.types.filter((t: any) => t.name[0] === 'CustomField')?.[0]?.members || [];
    manifest.Package.types = manifest.Package.types.map((type: any) => {
      if (['CustomObject'].includes(type.name[0])) {
        type.members = type.members.filter((customObjectName: string) => {
          // If a custom field is defined on the standard object, keep the standard object
          if (customFields.some((field: string) => field.startsWith(customObjectName + '.'))) {
            return true;
          }
          return customObjectName.endsWith('__c');
        });
      }
      type.members = type.members.filter((member: string) => {
        return !member.startsWith('standard__');
      });
      return type;
    });
  }
  // Update API version
  if (options.updateApiVersion) {
    manifest.Package.version[0] = options.updateApiVersion;
  }

  if (options.keepMetadataTypes && options.keepMetadataTypes.length > 0) {
    // Remove metadata types (named, and empty ones)
    manifest.Package.types = manifest.Package.types.filter((type: any) => {
      if (options.keepMetadataTypes.includes(type.name[0])) {
        uxLog("log", this, c.grey('kept ' + type.name[0]));
        return true;
      }
      uxLog("log", this, c.grey(t('removed') + type.name[0]));
      return false;
    });
  }

  // Remove metadata types (named, and empty ones)
  manifest.Package.types = manifest.Package.types.filter(
    (type: any) => !(options.removeMetadatas || []).includes(type.name[0]) && (type?.members?.length || 0) > 0
  );
  const updatedFileContent = buildXmlString(manifest, '  ');
  if (updatedFileContent !== initialFileContent.toString()) {
    await writeXmlFile(packageXmlFileOut, manifest);
    updated = true;
    if (packageXmlFile !== packageXmlFileOut) {
      message = `[sfdx-hardis] ${packageXmlFile} has been filtered to ${packageXmlFileOut}`;
    } else {
      message = `[sfdx-hardis] ${packageXmlFile} has been updated`;
    }
  }
  return {
    updated,
    message,
  };
}

export function shouldRetainMember(destructiveMembers: string[], member: string) {
  if (destructiveMembers.length === 1 && destructiveMembers[0] === '*') {
    // Whole type will be filtered later in the code
    return true;
  }
  const matchesWithItemsToExclude = destructiveMembers.filter((destructiveMember: string) => {
    if (destructiveMember === member) {
      return true;
    }
    // Handle cases wild wildcards, like pi__* , *__dlm , or begin*end
    if (destructiveMember.includes('*')) {
      const regex = new RegExp(destructiveMember.replace(/\*/g, '.*'));
      if (regex.test(member)) {
        return true;
      }
    }
    return false;
  });
  return matchesWithItemsToExclude.length === 0;
}
