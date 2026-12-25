# Test plan

| Requirement | How it is checked |
|---|---|
| Two players cannot be paid for one job | `sim.test`: one claim wins, second payout refused. `server.test`: eight live clients race for one call |
| Vehicles cannot duplicate | Three-day, eight-company run checks IDs, trucks and yards every half second |
| AI drivers navigate correctly | Same run: never off the road, never stationary for 75 seconds |
| Employees complete jobs | Hired driver and all seven rivals finish jobs unattended |
| Money stays consistent | Every company's ledger must equal its balance, to the dollar, throughout |
| Trucks recover from being stuck | A truck placed inside a tower returns to a road |
| Sessions survive disconnects | Socket killed, then server restarted; same company returns |
| Saves reload | Full world round trip, then keeps running |
| Jobs are reachable and solvable | Every road reaches every other; all 15 types claimed, hooked and delivered |
| Contracts can be fulfilled | Bid, win, serve, get paid; and lose one through misses |
| Mobile controls work | Real touch events on gas and steering together; target sizes; no tab overflows |
| Eight fleets run smoothly | 72 trucks: average step under 2.5 ms (about 0.1 ms measured) |
| Hostile clients | Forged commands, malformed messages, input flooding |

Browser tests play the production build with a driver that uses the same inputs a person does: three career jobs offline, a save and reload, then two browsers in one online city with a finished job and a forced reconnect.

**By hand, before release:** a full season on an iPhone and an Android phone, sound on both, a controller, eight people on mobile data.
