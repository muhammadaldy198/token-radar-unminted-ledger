# The Unminted Ledger — token launch radar

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/muhammadaldy198/token-radar-unminted-ledger/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/muhammadaldy198/token-radar-unminted-ledger/reward.svg)](https://make.fun/bounty/token-radar-01)

342 protocols record no token in the sealed snapshot. None is omitted:
198 farmable (the house watchlist screen applied at every TVL) plus
144 set aside and priced separately at a residual fraction, while the
416 protocols that record a token price the board as peers.
Watchlist coverage 40/40, recomputed on the page by `integrityCheck()`.

Value is fitted on the 129 peers with a positive mcap
(`log10(mcap) = a + 0.51·log10(TVL) + category offset`, offset shrunk by
n/(n+8), bounded growth and age terms; two-fold held-out median miss
reported in the dashboard method panel). Every row carries a costed
farm plan — day, dollars at risk, minutes, transactions — or a
set-aside verdict where the screen says not to farm.

Run: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>`
