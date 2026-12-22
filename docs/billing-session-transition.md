# Billing during an account change

A checkout confirmation, billing portal, offer or cancellation belongs to the session that started it. The PWA now checks the existing account and session revision across asynchronous work. A newer checkout supersedes any outstanding confirmation, even when both checkouts are for the same account. Only one confirmation at a time runs for that checkout.

A late confirmation cannot mark a new account as subscribed, stop a different checkout, close another paywall or announce success. A portal response for a former login closes its waiting tab. A late offer, answer or decline cannot continue into an action for someone else. Session expiry clears pending checkout state, dismisses payment choices and releases busy controls.

Existing plans, prices, copy, entitlements, cancellation terms and server-side access checks are unchanged. The same provider gates apply. There is no new experiment, flag, storage, migration or recurring request. Account isolation applies to every login. Requests already received by the provider may finish for the original account. The client cannot revoke a portal already opened elsewhere.

## Checks

`tests/billing-session-transition.spec.js` exercises account changes, a replacement session for the same user, two simultaneous checkout results, sign-out with an open offer, a delayed retention read or decline, stale portal navigation and normal single-flight confirmation. Local demo responses and simulated waiting tabs keep all test transactions off the network. No money, plan settings, or production accounts were used.
