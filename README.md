# makefun-news-image-20261205

One image summing up the world news of Saturday 5 December 2026,
drawn by a program for the make.fun `news-image-20261205` bounty.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node, standard library only) draws a 1024x1024 newspaper
front page — masthead with the date, the lead story (Ukraine: Abu Dhabi
talks end), and eight more stories from the day — and writes it to
`entry.png`. No network, fully deterministic: two runs write identical
bytes.

## The day's stories

- Ukraine: Abu Dhabi talks end with no deal; US envoys head to Moscow
  and Dublin; Russian strikes on Kyiv kill 25 and damage the German
  embassy.
- Russia: blast at the Sarov nuclear research centre kills five.
- US–Iran: Trump rejects an Iran peace deal; Iran's president says he
  is open to talks.
- Markets: Bitcoin slips below $50,000.
- Technology: King Charles III and tech leaders unveil principles on
  AI risks.
- Gaza: winter rains flood displacement camps.
- Sport: Gukesh draws game nine of the World Chess Championship;
  Sindarov keeps his lead.
- Papua: unrest death toll rises to 62.
- Gulf: a US F-16 crashes near the Strait of Hormuz; the pilot is
  rescued.
