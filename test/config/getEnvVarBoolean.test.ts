// A boolean switch read from an env var: the callers fall back to their config property when it is null
import { expect } from 'chai';
import { getEnvVarBoolean } from '../../src/config/index.js';

describe('getEnvVarBoolean()', () => {
  const ENV_VAR = 'SFDX_HARDIS_TEST_BOOLEAN_SWITCH';

  afterEach(() => {
    delete process.env[ENV_VAR];
  });

  it('is null when the env var is not set', () => {
    delete process.env[ENV_VAR];
    expect(getEnvVarBoolean(ENV_VAR)).to.equal(null);
  });

  it('is true for true and 1, whatever the case', () => {
    for (const value of ['true', 'TRUE', 'True', '1']) {
      process.env[ENV_VAR] = value;
      expect(getEnvVarBoolean(ENV_VAR), value).to.equal(true);
    }
  });

  it('is false for false and 0, whatever the case', () => {
    for (const value of ['false', 'FALSE', '0']) {
      process.env[ENV_VAR] = value;
      expect(getEnvVarBoolean(ENV_VAR), value).to.equal(false);
    }
  });

  it('is null for any other value, and for an unresolved Azure expression', () => {
    for (const value of ['yes', 'on', '2', '$(SFDX_HARDIS_TEST_BOOLEAN_SWITCH)']) {
      process.env[ENV_VAR] = value;
      expect(getEnvVarBoolean(ENV_VAR), value).to.equal(null);
    }
  });
});
