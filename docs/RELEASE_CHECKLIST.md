# Release Checklist — staging

Each gate needs evidence: a recorded test run, a report section, or a named approval.
Unticked means not yet demonstrated. Production release is a separate decision that needs
the owner's explicit approval and is not covered by these gates.

## Final staging release criteria

- [x] Reference investigation completed — `reference-analysis/` (observable parts; gaps in REFERENCE_GAPS.md)
- [ ] All verified requirements implemented
- [ ] Customer-facing website fully functional
- [ ] Booking backend fully functional
- [ ] Booking availability verified (integration and concurrency suites)
- [ ] Pricing calculations verified (unit suite)
- [ ] Customer authentication tested
- [ ] Admin dashboard functional
- [ ] Payment sandbox integration verified
- [ ] No unresolved critical or high security vulnerabilities
- [ ] Authorisation tests passed
- [ ] Unit tests passed
- [ ] Integration tests passed
- [ ] End-to-end regression tests passed
- [ ] Responsive behaviour verified (390 / 768 / 1280 px)
- [ ] Performance targets met
- [ ] Staging deployment successful
- [ ] Staging smoke tests passed
- [ ] Backup and restoration verified
- [ ] Documentation complete
- [ ] Release report generated (RELEASE_REPORT.md)

## External blockers (need the owner)

| Item | Needed for | Status |
|---|---|---|
| ConnectIPS UAT merchant id, app id, password, signing certificate | Payment sandbox verification | Not provided |
| Bank card gateway sandbox | Card payments | Not provided |
| Google OAuth client id | Live Google sign-in | Not provided |
| SMTP credentials | Real email delivery | Not provided |
| SMS provider token | Real SMS delivery | Not provided |
| S3-compatible bucket and keys | Staging file storage | Not provided |
| Staging host, domain, TLS | Deployment gates | Not provided |
| Approval to deploy to staging | Any exposure | Not given |

## Open owner decisions

REFERENCE_GAPS.md G-1 to G-5.
