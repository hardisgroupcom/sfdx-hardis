// Searches with regular expressions.
import * as path from 'path';
import { uxLog } from './uxLog.js';

// Catch matches in files according to criteria
export async function catchMatches(catcher: any, file: string, fileText: string, commandThis: any) {
  const matchResults: any[] = [];
  if (catcher.regex) {
    // Check if there are matches
    const matches = await countRegexMatches(catcher.regex, fileText);
    if (matches > 0) {
      // If match, extract match details
      const fileName = path.basename(file);
      const detail: any = {};
      for (const detailCrit of catcher.detail) {
        const detailCritVal = await extractRegexGroups(detailCrit.regex, fileText);
        if (detailCritVal.length > 0) {
          detail[detailCrit.name] = detailCritVal;
        }
      }
      const catcherLabel = catcher.regex ? `regex ${catcher.regex.toString()}` : 'ERROR';
      matchResults.push({
        fileName,
        fileText,
        matches,
        type: catcher.type,
        subType: catcher.subType,
        detail,
        catcherLabel,
      });
      if (commandThis.debug) {
        uxLog(
          "other",
          commandThis,
          `[${fileName}]: Match [${matches}] occurrences of [${catcher.type}/${catcher.name}] with catcher [${catcherLabel}]`
        );
      }
    }
  }
  return matchResults;
}

// Count matches of a regex
export async function countRegexMatches(regex: RegExp, text: string): Promise<number> {
  return ((text || '').match(regex) || []).length;
}

// Get all captured groups of a regex in a string
export async function extractRegexGroups(regex: RegExp, text: string): Promise<string[]> {
  const matches = ((text || '').match(regex) || []).map((e) => e.replace(regex, '$1').trim());
  return matches;
  // return ((text || '').matchAll(regex) || []).map(item => item.trim());
}

export async function extractRegexMatches(regex: RegExp, text: string): Promise<string[]> {
  let m;
  const matchStrings: any[] = [];
  while ((m = regex.exec(text)) !== null) {
    // This is necessary to avoid infinite loops with zero-width matches
    if (m.index === regex.lastIndex) {
      regex.lastIndex++;
    }
    // Iterate thru the regex matches
    m.forEach((match, group) => {
      if (group === 1) {
        matchStrings.push(match);
      }
    });
  }
  return matchStrings;
}

export async function extractRegexMatchesMultipleGroups(regex: RegExp, text: string): Promise<any[]> {
  let m;
  const matchResults: any[] = [];
  while ((m = regex.exec(text)) !== null) {
    // This is necessary to avoid infinite loops with zero-width matches
    if (m.index === regex.lastIndex) {
      regex.lastIndex++;
    }
    // Iterate thru the regex matches
    const matchGroups: any[] = [];
    m.forEach((match) => {
      matchGroups.push(match);
    });
    matchResults.push(matchGroups);
  }
  return matchResults;
}
