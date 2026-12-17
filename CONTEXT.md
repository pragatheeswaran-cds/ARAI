# Apparel Returns Analysis

Analysis of suspected return abuse in Indian online apparel retail.

## Language

**Returns Analyst**:
The person who investigates customers for suspected return abuse and reviews evidence from their orders and returns.
_Avoid_: Return Analyst

**Customer Investigation**:
A review of a customer's return behaviour and supporting evidence to assess suspected abuse.

**Return-item Inspection**:
A physical examination of an individual returned garment to assess its identity and condition.
_Avoid_: QA when the intended meaning is physical inspection of a returned item

**Legitimate Heavy Returner**:
A customer with frequent legitimate returns; high return activity alone does not establish abuse.

**Suspected Return Abuse**:
Potential misuse of the returns process that warrants investigation, rather than a confirmed finding of misconduct.
_Avoid_: Confirmed fraud when only a risk signal is available

**Wardrobing Indicator**:
Behavioural evidence consistent with buying clothing for temporary use and then returning it. The indicator does not establish that a garment was worn.

**Commercial Cost**:
The economic burden associated with a customer's orders and returns, which can arise even when the customer follows the return policy.

**SKU Investigation**:
A review of a specific product variant's return patterns to understand why returns are elevated, including whether product quality contributes.

**Suspected SKU Quality Issue**:
A possible product problem that explains returns for a specific SKU. It does not establish misconduct by its buyers or rule out separate customer abuse.

**Suspected Abuse Targeting**:
Evidence that a SKU is being selected for return abuse, rather than elevated returns being explained solely by product quality. On the Products / SKU screen this reading of a style is shown as "Customer-driven" (owner: Returns policy), beside "Quality issue" (owner: Merchandising).
_Avoid_: Abuse target in text shown to analysts

**Unexplained Excess Returns**:
Return activity that remains unusually high after accounting for relevant purchasing context. It is an investigation signal, not proof of abuse.

**Pending Return Item**:
A submitted return item awaiting the inspection stage at which prioritization occurs; its eventual inspection result is not yet available to that decision.

**Case**:
The review of one customer in one snapshot. A customer has a case there when they are in that snapshot's review queue, or when a reviewer acted on them; a customer the gate leaves at Low or Warning with no review event is auto-logged and has none. The identifier is the snapshot's date (IST, YYMMDD) and the customer's own number: CASE-260809-03245 for W5401-C03245 on the 09 Aug 2026 snapshot, so the same customer's cases on two snapshots read apart. It is not a single return.
_Avoid_: Using case for one return or one refund; using case and customer as if they were the same (a customer is the person across snapshots); calling the queue's count "suspected customers", "total cases" or "alerts" (it is **cases in queue**)

**Risk Level**:
Where a customer stands against the review budget: Critical (selected for review and in a detected ring), High (selected for review otherwise), Medium (a score of 90 or above, not selected) and Low. A presentation rule over the results, not a model output. The screens title it "Level" in the queue and "Risk level" on the Dashboard, and say "coordinated group" where this entry says ring.
_Avoid_: Tier in text shown to analysts; severity

**Case Status**:
Open (not yet taken up), In Review (opened by a reviewer), Escalated (handed to the investigation team) or Closed. A closed case says how it ended: cleared, confirmed after escalation, or not confirmed after escalation. The screens show Open as "Not started", and the four as the progress steps at the head of a case.
_Avoid_: Approved, rejected, awaiting approval (the earlier two-person workflow)

**Clear**:
A reviewer's decision that a case needs no further action; it closes the case as cleared.

**Escalate**:
A reviewer's decision to hand a case to the investigation team. A lead later closes it with the outcome.

**Lead**:
A person with the approver role, who closes an escalated case as confirmed or not confirmed.
_Avoid_: Second reviewer, approver in text shown to analysts

**Suspected**:
The word for anything that describes the customers selected for review rather than a confirmed case. Since the screens of 17 Dec 2026 no figure on screen carries the word (the earlier Dashboard had a suspected return rate and a suspected loss trend); the screens say "in the review queue" and "selected for review".
_Avoid_: Fraud rate, fraud loss, false claim when nothing has been confirmed

**Flag** and **Observation**:
Only a customer is flagged: flagged for review means selected into the review queue, worth a look and not proven. An observation is something one return line shows (Claim, no item back; Claim matched by a linked account; After the window closed; Late in the return window). An observation is about the line and is not a finding; it is marked in orange only when the customer-level pattern it belongs to holds for that customer.
_Avoid_: Flagged line, flagged return, flagged SKU; suspicious line

**Cases Views**:
The four lists of the Cases screen: Review queue (the cases selected for review in this dataset), My cases (the cases the signed-in reviewer holds), All customers (every customer of the dataset, found by ID, email or phone, in the queue or not) and Linked groups (the linked-account groups of the run).
_Avoid_: Risk Queue, Investigations, Customers, Network Graph (the earlier names of these lists as separate screens)

**Case Page**:
The page of one case, titled by its identifier. Under the progress steps and five figures of the customer it has five tabs: Evidence (what drives the score, observed patterns, return lines to check, the memo), Linked accounts, History (the customer dataset by dataset), Notes (the append-only record of actions) and Returns (the return and order lines). Decisions are made in a panel that opens beside the tabs.

**Dataset** (on screen):
What the screens call a snapshot: one upload of a world at its cutoff. The cutoff reads "Data as of" and the header's switcher moves between the scored snapshots. World and snapshot remain the words of the data model, the API and the command line.
_Avoid_: Dataset for a world (a world has many snapshots)

**Model Detail**:
The switch in the header that adds what an analyst of the model reads and a reviewer does not need: run and bundle identifiers, the points behind a score, the threshold slider, the return-rate rule's rank and the comparison with the rule. Off until ticked.

**Linked-account Group**:
Accounts joined by shared identifiers. A ring is a group whose claims matched or whose members sit in the queue together; a household shares an address and a device and nothing else. Membership is evidence, not guilt.

**Coordinated Group**:
The name the screens give a ring. Ring stays the word of the data model, the evaluation and the records; text shown to an analyst says coordinated group.
_Avoid_: Ring, fraud ring in text shown to analysts

**Contact Details**:
The region, email and phone of an account, optional in the data. They are shown to the analyst and are never model inputs.

**Evidence Graph**:
The links between accounts that an analyst is shown: any two shared identifier types out of address, device, payment method, phone number and mailbox. It is wider than the graph the model reads, which uses the three order identifiers only; it changes what is shown and never a score, a rank or a selection.
_Avoid_: Saying the model uses phone or email
