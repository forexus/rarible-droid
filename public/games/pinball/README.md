# Rarible Droid Pinball 3D

A black-and-yellow Rarible pinball table rendered in 3D (three.js). `index.html` is the whole game in one file: code, art and the Rarible logo are inside it.
It needs no build step and no server code. It loads three.js r128 from cdnjs and one font (Chakra Petch) from Google Fonts, so players need to be online. It needs WebGL.

## Put it on the site

Own page: upload `index.html` to a folder such as `/pinball/` and link to it.

Inside an existing page:

    <iframe src="/pinball/index.html" title="Rarible Droid Pinball"
            style="width:100%;height:100vh;border:0" allow="autoplay; fullscreen"></iframe>

The table is tall, so give it as much height as you can. In an iframe, players click the game once so it receives keyboard input.

## How to play

- Shots award items of three rarities. The rings above the flippers show progress: 3 Legendary, 7 Rare, 9 Common.
  - 3 Legendaries light the next Drop (mode) at the Ring, the centre ramp.
  - 7 Rares light a Mystery award at the Vault.
  - 9 Commons light Floor Sweep multiball at the Sweeper.
  - All three full at once starts Mint Frenzy: every shot is a jackpot and resets a 20 second timer.
- Each Ring shot shuts the Gas Gate. Bash it twice to reopen the Ring.
- Six Drops: Gas War, Bid Battle, Whale Watch, Floor Defense, Rug Escape, Genesis Key. Each has a 60 second goal.
- Multiballs: Collection (hit 9 different features, start at the left orbit), Cross-Chain (inlanes light the lock, three locks at the Bridge Ramp),
  Airdrop (spinners earn points; 5,000 lights it at either orbit), Floor Sweep (9 Commons).
- The Grand Mint, the wizard mode, opens at the Ring after all six Drops and the Collection, Cross-Chain and Airdrop multiballs have been played.

## Editing

`src/` holds the readable source; `mark.png` and `word.webp` are the logo files. Run `python3 build.py` to regenerate `index.html`.
