// Markdown helpers shared by the sfdx-hardis Pull Request comments.

/** Text inside a line of a comment: one line, no HTML tag. */
export function escapePrCommentInline(text: string): string {
  return (text || '').replace(/\r?\n/g, ' ').replace(/</g, '&lt;');
}

/** Text inside a markdown table cell: one line, no HTML tag, no column separator. */
export function escapePrCommentCell(text: string): string {
  return escapePrCommentInline(text).replace(/\|/g, '\\|');
}

/**
 * Rank of an org branch in the columns of a comment matrix, so they read in the order of the
 * pipeline: integration, uat, preprod, production, the other branches first.
 */
export function getOrgBranchWeight(orgBranch: string): number {
  const b = orgBranch.toLowerCase();
  if (b.startsWith('prod') || b === 'main' || b === 'master') return 4;
  if (b.startsWith('preprod') || b.startsWith('staging')) return 3;
  if (b.startsWith('uat') || b.startsWith('recette')) return 2;
  if (b.startsWith('integ') || b.startsWith('int')) return 1;
  return 0;
}
