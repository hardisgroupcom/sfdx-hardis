import { expect } from 'chai';
import { markdownToAdf, markdownToJiraWiki, markdownToPlainText } from '../../../../src/common/ticketProvider/utils/markdownToTicketFormats.js';
import { toStrictMarkdown } from '../../../../src/common/ticketProvider/utils/ticketQualify.js';

describe('markdownToJiraWiki code', () => {
  it('escapes a {code} or {noformat} inside a code block, so the block cannot end early', () => {
    expect(markdownToJiraWiki('```js\nconst a = "{code}";\n```')).to.equal('{code:js}\nconst a = "\\{code}";\n{code}');
    expect(markdownToJiraWiki('```\n{noformat}\n```')).to.equal('{noformat}\n\\{noformat}\n{noformat}');
  });

  it('escapes the braces of inline code, so the monospace span cannot close early', () => {
    expect(markdownToJiraWiki('`a}}b`')).to.equal('{{a\\}\\}b}}');
    expect(markdownToJiraWiki('`plain`')).to.equal('{{plain}}');
  });
});

describe('markdown entities in the ticket formats', () => {
  const adfTexts = (markdown: string): string[] => JSON.stringify(markdownToAdf(markdown)).match(/"text":"[^"]*"/g) || [];

  it('decodes the entities of plain text', () => {
    expect(markdownToJiraWiki('a &lt; b &amp; c')).to.equal('a < b & c');
    expect(markdownToPlainText('a &lt; b &amp; c')).to.equal('a < b & c');
    expect(adfTexts('a &lt; b &amp; c')).to.deep.equal(['"text":"a < b & c"']);
  });

  it('keeps inline code as typed, entities and angle brackets included', () => {
    expect(markdownToJiraWiki('Use `&nbsp; a < b &lt;`')).to.equal('Use {{&nbsp; a < b &lt;}}');
    expect(markdownToPlainText('Use `&nbsp; a < b &lt;`')).to.equal('Use &nbsp; a < b &lt;');
    expect(adfTexts('`&nbsp; a < b`')).to.deep.equal(['"text":"&nbsp; a < b"']);
    expect(toStrictMarkdown('Branch `promotion/<source>`')).to.equal('Branch `promotion/<source>`');
  });

  it('keeps an ampersand of a link URL as one character', () => {
    expect(JSON.stringify(markdownToAdf('[policy](https://example.com/a?b=1&c=2)'))).to.contain('"href":"https://example.com/a?b=1&c=2"');
  });
});

describe('task lists in the ticket formats', () => {
  it('writes a task list item like a bullet, without its checkbox', () => {
    expect(markdownToJiraWiki('- [ ] todo\n- [x] done')).to.equal('* todo\n* done');
    expect(markdownToJiraWiki('* [ ] loose\n\n* [x] loose 2')).to.equal('* loose\n* loose 2');
    expect(markdownToPlainText('- [ ] todo\n- [x] done')).to.equal('- todo\n- done');
    expect(toStrictMarkdown('- [ ] todo\n- [x] done')).to.equal('- todo\n- done');
    expect(toStrictMarkdown('* [ ] loose\n\n* [x] loose 2')).to.equal('- loose\n- loose 2');
  });

  it('starts each ADF list item with the paragraph of its text', () => {
    const adf: any = markdownToAdf('- [ ] todo\n- [x] done');
    expect(adf.content[0].type).to.equal('bulletList');
    expect(adf.content[0].content.map((item: any) => item.content[0])).to.deep.equal([
      { type: 'paragraph', content: [{ type: 'text', text: 'todo' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'done' }] },
    ]);
  });
});
