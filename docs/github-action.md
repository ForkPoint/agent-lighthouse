# GitHub Action

The repository root `action.yml` is a composite action. It runs the CLI with `--output=terminal,html,json,md` and can comment the Markdown summary on a pull request.

```yaml
name: Agent Lighthouse

on:
  pull_request:
    branches: [main]

jobs:
  agent-lighthouse:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: ForkPoint/agent-lighthouse@main
        with:
          url: https://staging.example.com
          min-score: "85"
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

## Inputs

| Input             | Default     | Effect                                                     |
| :---------------- | :---------- | :--------------------------------------------------------- |
| `cli-version`     | `latest`    | Exact published CLI version such as `12.0.0`, or `latest`. |
| `url`             | required    | The URL to scan.                                           |
| `min-score`       | `"0"` (off) | Fail the step below this overall score.                    |
| `assert-category` | none        | One `id:min` threshold, such as `structured-data:85`.      |
| `output-dir`      | `./reports` | Where the reports go.                                      |
| `comment-on-pr`   | `"true"`    | Post `agent-lighthouse-report.md` as a PR comment.         |
| `github-token`    | none        | Token for the comment. Without it no comment is posted.    |

- The comment is posted only on `pull_request` events. It is posted when a `min-score` or `assert-category` check fails too, so the PR shows why the job failed.
- The action stages each scan in its own directory. Once JSON, HTML, and Markdown are present, it copies them to `output-dir` and sets the `report-directory` output to the staged directory. Comments read from this run's staged reports.
- The default uses the latest published CLI. For reproducible scans, pin both the action revision and the CLI. Set `cli-version: "12.0.0"` under `with` to select that release.
- The repository publishes no `v*` tags. To pin the action's own steps, use a commit SHA: `ForkPoint/agent-lighthouse@<sha>`.
- For other flags, run the CLI directly. [In CI](./cli.md#in-ci)

To keep the current run's reports as an artifact, give the action step `id: lighthouse` and add this upload step.

```yaml
- name: Upload report
  if: ${{ !cancelled() && steps.lighthouse.outputs.report-directory != '' }}
  uses: actions/upload-artifact@v4
  with:
    name: agent-lighthouse-report
    path: ${{ steps.lighthouse.outputs.report-directory }}
```

## Marketplace listing

- Name: `Agent Lighthouse Audit`
- Description: `Audit websites for AI-agent readiness, LLM crawler access, MCP discovery, WebMCP, and Schema.org signals in CI`
- Categories: Code Quality, Testing, Utilities
