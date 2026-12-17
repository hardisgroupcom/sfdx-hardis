import { expect } from 'chai';
import { hasSkipHardisHooksFlag, shouldSkipHardisHooks } from '../../src/hooks/skipHardisHooks.js';

describe('skipHardisHooks', () => {
  describe('hasSkipHardisHooksFlag', () => {
    it('detects the bare flag and --skip-hardis-hooks=true', () => {
      expect(hasSkipHardisHooksFlag(['--skip-hardis-hooks'])).to.equal(true);
      expect(hasSkipHardisHooksFlag(['--json', '--skip-hardis-hooks=true'])).to.equal(true);
    });

    it('ignores other arguments, prefixes and false values', () => {
      expect(hasSkipHardisHooksFlag([])).to.equal(false);
      expect(hasSkipHardisHooksFlag(undefined)).to.equal(false);
      expect(hasSkipHardisHooksFlag(['--skip-hardis-hooks=false'])).to.equal(false);
      expect(hasSkipHardisHooksFlag(['--skip-hardis-hooks-now'])).to.equal(false);
      expect(hasSkipHardisHooksFlag(['--create-only'])).to.equal(false);
    });
  });

  describe('shouldSkipHardisHooks', () => {
    it('reads argv from hook options for any command', () => {
      expect(shouldSkipHardisHooks({ argv: ['--skip-hardis-hooks'] })).to.equal(true);
      expect(shouldSkipHardisHooks({ argv: ['hardis:org:monitor'] })).to.equal(false);
      expect(shouldSkipHardisHooks({})).to.equal(false);
    });
  });
});
