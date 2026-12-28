# CI Quality Gates

The GitHub Actions workflow at `.github/workflows/quality-gates.yml` defines the initial
pull-request and master-branch quality gate.

## Jobs

| Job | Checks |
|---|---|
| .NET | Restore, Release build, full solution test run on .NET 10 |
| Go | `go test ./...` and `go vet ./...` for PunchDataService and ImportExportService |
| Web | Yarn locked install, ESLint, TypeScript check, Next.js production build |
| Secret scan | Gitleaks over the checked-out Git history |

## Important operating notes

- This workflow is a first baseline, not evidence that the repository currently passes.
- Secret scanning is expected to identify credentials already committed to the repository. A failing
  scan is a security finding that must be remediated; do not suppress real credentials.
- SQL Server-dependent integration tests may require a later dedicated SQL Server service
  container or isolated test database. This initial workflow intentionally does not provide a
  production database or use repository credentials.
- The workflow uses read-only GitHub token permissions and does not deploy or publish artifacts.
- Protect `master` with required checks only after the workflow has executed successfully and the
  required job names are confirmed in repository settings.
