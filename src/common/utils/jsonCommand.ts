import { ux } from '@oclif/core';
import { SfCommand } from '@salesforce/sf-plugins-core';

export abstract class JsonCommand extends SfCommand<any> {
  public override logJson(json: unknown): void {
    if (!this.jsonEnabled()) return super.logJson(json);
    // Omit the Salesforce theme so FORCE_COLOR cannot add ANSI escapes to --json output.
    ux.stdout(ux.colorizeJson(json));
  }
}
