---
title: "ExperienceBundle Metadata API not enabled (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners1 Partners1 wasn't deployed because ExperienceBundle isn't enabled for Aura sites.\""
---
<!-- markdownlint-disable MD013 -->
# ExperienceBundle Metadata API not enabled

## Detection

- RegExp: `Error (.*) wasn't deployed because ExperienceBundle isn't enabled for Aura sites`

## Examples

- `Error Partners1 Partners1 wasn't deployed because ExperienceBundle isn't enabled for Aura sites.`

## Resolution

```shell
The ExperienceBundle Metadata API is not enabled for Aura sites in the target org.
- In the target org (and in the source org before retrieving), go to Setup -> Digital Experiences -> Settings and check "Enable ExperienceBundle Metadata API"
- Then run the job again
```
