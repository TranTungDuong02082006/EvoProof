# Jira seed for the EvoProof billing demo

Create a Story titled **Preserve payment idempotency on retry**.

Use this description.

> A customer can retry a payment request after a lost response. Two requests with the same payment key and amount must return the same payment ID and persist exactly one provider charge. Repeating the request must not create a second charge.
>
> The billing domain must not import the infrastructure module directly. Inject the provider through the composition layer. Unresolved imports are unverified.

Create a linked backlog Story titled **Support a second payment provider**.

> Keep the default route and existing retry behavior. For a request with region `secondary`, route payment through the second provider. Both candidate patches use the same acceptance and regression suite. The patches are pre-authored and each is evaluated from the same baseline under the same runner profile.

Use the criterion IDs `billing-idempotency`, `billing-domain-boundary`, and `billing-second-provider`. The default demo request is key `first` for amount 25. The alternate judge request uses key `judge-retry` for amount 49.
