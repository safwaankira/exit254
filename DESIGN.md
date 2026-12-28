# Design: Exit254

- **First screen's job:** someone who builds or judges Stellar apps pastes one thing (a contract ID, a GitHub link or a circuit) and within 10 seconds knows whether it depends on BN254, and which line stops it from leaving.
- **Main action:** "Try a real contract". It reads a real mainnet contract and says what it found.
- **Physical metaphor:** a lit exit sign on a painted wall. When a contract depends on BN254, or a circuit can't leave, the lights go out and only the sign glows.
- **Human-made references:** [exit signs](https://en.wikipedia.org/wiki/Exit_sign) (ISO 7010 green, one arrow, a doorway, read in a second) for the look; a plain search box for the layout, one field and one button.
- **Closest rival's first screen:** [AegisPQ](https://adarshkr7.github.io/aegispq/) opens a sample vault of its own. Ours checks the visitor's own contract or code.
- **Colours:** `#006b45` sign, `#f4faf4` letters, `#dfe5e1` wall, `#12211a` ink, `#d6f59a` glow (lights out only).
- **Type:** Overpass, drawn from road-sign lettering. Code is in the system monospace.
- **Second action:** "Forge a payment". Two doors side by side: the BN254 one glows and pays the thief, the moved one stays shut and green.
- **Screenshot moment:** the page goes dark, the sign glows, and the headline names the problem.
- **States:** empty field, checking (says what it is reading), Stellar node down (shows our 28 December reading, labelled), GitHub limit reached, circuit split over files, no circuit found. On phones the door goes away and the field stacks.
- **Outsider test (29 December, a fresh agent with only the link):** circomlib was wrongly cleared, MACI was told it had no circuits, and "can't move yet" gave no next step. All three fixed.
- **Waivers:** heavy display weight and one big colour block, because it is a sign.

```json ui-check
{"steps":[{"click":"role=button[name=\"Try a real contract\"]"}],"expect":{"selector":"#result[data-done=true]"}}
```
