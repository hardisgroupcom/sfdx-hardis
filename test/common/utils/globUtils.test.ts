import { expect } from 'chai';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { glob, escape } from '../../../src/common/utils/globUtils.js';

describe('globUtils', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'glob-utils-'));
    fs.mkdirSync(path.join(root, 'force-app', 'classes [old]'), { recursive: true });
    fs.writeFileSync(path.join(root, 'force-app', 'classes [old]', 'NS__A.cls'), '');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('finds files when the pattern starts with a path of the current system', async () => {
    expect(await glob(path.resolve(root, 'force-app') + '/**/NS__*')).to.have.length(1);
    expect(await glob(path.join(root, '**', '*.cls'), { ignore: ['**/node_modules/**'] })).to.have.length(1);
  });

  it('matches escaped special characters literally', async () => {
    const pattern = `force-app/${escape('classes [old]')}/*.cls`;
    expect(await glob(pattern, { cwd: root })).to.have.length(1);
    expect(await glob('force-app/classes [old]/*.cls', { cwd: root })).to.have.length(0);
  });
});
