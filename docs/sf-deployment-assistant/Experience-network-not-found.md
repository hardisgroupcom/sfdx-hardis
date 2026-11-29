---
title: "Experience network not found (Deployment assistant)"
description: "How to solve Salesforce deployment error \"Error Partners In field: Network - no Network named Partners found\""
---
<!-- markdownlint-disable MD013 -->
# Experience network not found

## Detection

- RegExp: `Error (.*) In field: Network - no Network named (.*) found`

## Examples

- `Error Partners In field: Network - no Network named Partners found`

## Resolution

```shell
{1} refers to the Experience Cloud site {2}, which is not in the target org.
- Deploy the Network {2} with its CustomSite and ExperienceBundle (or DigitalExperienceBundle)
- Or create the site in the target org first, with the same name and URL
```
