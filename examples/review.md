## JSON shape comparison

4 review · 1 insufficient evidence · 1 added · 1 changed · 5 stable

Included 7 of 12 rows · 5 nested paths collapsed

| Field | Status | Before | After | Observation |
| --- | --- | --- | --- | --- |
| <code>$.orders&#91;&#93;.buyer</code> | review | 3/3 (object 3) | 4/4 (object 3, null 1) | New nulls |
| <code>$.orders&#91;&#93;.buyer.name</code> | review | 3/3 (string 3) | 2/3 (string 2) | Now sometimes absent |
| <code>$.orders&#91;&#93;.legacy</code> | review | 3/3 (object 3) | 0/4 (—) | Field absent · nested 2 |
| <code>$.orders&#91;&#93;.total</code> | review | 3/3 (number 3) | 4/4 (string 1, number 3) | New non-null type |
| <code>$.orders&#91;&#93;.items</code> | evidence | 3/3 (array 3) | 4/4 (array 4) | No later array items · nested 3 |
| <code>$.orders&#91;&#93;.priority</code> | added | 0/3 (—) | 4/4 (boolean 4) | New field |
| <code>$.orders&#91;&#93;.promo</code> | changed | 1/3 (string 1) | 2/4 (string 2) | Higher coverage |

Observed samples only. Coverage counts direct parent objects. A present null is not missing.
