# 0017. The activity log, notifications, and a forgotten password

Date: 2026-12-27
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md), [ADR-0014](0014-owners-and-profit.md), [ADR-0015](0015-payroll-and-advances.md)

## Context

The system wrote an audit log that nobody could read, and that did not know who had made a change: the middleware looked for the user before the token of the API was read. Requests that need an approval were only found by the people who opened the right page. A user who forgot the password needed an administrator.

## Decision

**Activity log**

1. The log knows its user and its company from now on. `created_by` is written with the same user. Older rows have no person, and the page says so.
2. `GET /api/activity/` is for CompanyAdmin and Auditor (`core.activity.view`). Changes of one person to one record within ten minutes are one line, because a document is saved in several calls. What the system writes by itself when a document is posted is left out.
3. Nothing changes or deletes a line of the log. A password is recorded as changed, without any value.

**Notifications**

4. A message has one reader. It is written in the same transaction as the event: somebody waits for this user (a transfer, an advance, a payroll, an owner's movement, a distribution), or a request of this user was decided.
5. Who is told follows the permission that may act, in the branch of the document. The person who did it is not told.
6. When the decision is taken, the messages that asked for it are marked as read for everyone. Messages are deleted after 90 days.
7. The page asks for the number once a minute while it is on the screen. No WebSocket and no queue: a minute is soon enough for an approval, and the demo runs without another service.

**Forgotten password**

8. The user gets a link by e-mail. It works once, for one hour (`default_token_generator` of Django). The reply is the same whether or not the address has an account, and the message is sent beside the request, so the time says nothing either. Three messages an hour to one address.
9. The secret is behind the `#` of the address, which a browser sends to no server, and the page takes it out of the address at once. The host of the link comes from `FRONTEND_URL` and never from the request.
10. A new password signs out every device (`CHECK_REVOKE_TOKEN`). The one that changed it in the profile goes on with new tokens.
11. A server without `EMAIL_HOST` answers `503`, and the page points to the company admin, who can set a password in Settings.

## Consequences

- Everybody signs in once after this version is installed, because the older tokens do not name a password.
- The e-mail account of the server has to be set by whoever runs it (`EMAIL_*` in `.env`).
- A message is lost when the backend stops in the second in which it is sent. The user asks again.
- Changes made with SQL or with `QuerySet.update()` are not in the log.
