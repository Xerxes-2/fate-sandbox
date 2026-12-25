# Direction Packet Contract

## Turn-ending flow

1. Finish domain settlement in state first.
2. Finish the turn with one accepted `submit_direction_packet`. If validation rejects an attempt, repair the packet and retry.
3. Do not output narration outside tool calls.

## Packet language boundary

- Write packet fields in Simplified Chinese, as short plain statements of fact.
- Do not prewrite finished prose: no imagery, rhythm, or narration the renderer could copy. State what happened and leave the wording to the renderer.
- Use the Chinese names already in Game State and `lookup` for people, places, classes, and abilities, character for character. Do not back-translate or invent another rendering.
- Give a new original character a Chinese name when creating it with `upsert_actor`; foreign names are transliterated once and reused.

## Field writing rules

Fields marked `binding` must reach the rendered scene in facts, agency, cause, and outcome. Binding does not require the renderer to preserve packet wording. Fields marked `free` are optional suggestions.

- `playerAction` (`binding`): the settled player intent as actively performed this turn. Preserve the core meaning while completing reasonable speech, movement, reactions, and minor tactics. Do not turn it into a new major decision, protected disclosure, or irreversible commitment.
- `resolvedChanges` (`binding`): every settled visible fact that landed this turn. Include time, wounds, mana, money, location, revelation, combat verdict, relationship signal, and cost when relevant. Write what the player should see, hear, feel, or infer.
  - The player reads this list verbatim. Never mention beats, objective or threat ids, or other engine terms; opening or closing a beat is not a change the player sees. Include only what the protagonist perceived, did, or was told this turn. Offscreen events, NPC plans, and what someone will do later stay out, even when they are already settled in state.
    - Bad: "the owner is telling her sister that he will sell the café". The protagonist was not there.
    - Good: "the café has a closed sign on the door". She can see it.
- `npcStances` (`player-safe`): one entry per present NPC who acts on their own initiative this turn. Leave out NPCs who only listen or react; omit the field when nobody does.
  - `stance` is the baseline tone, and `wants` the standing desire. Add `refusesToSay` only when this NPC is actually dodging a topic this turn: name the topic, never the secret itself. Most NPCs are not hiding anything.
  - `move` (`binding`) is one concrete line, demand, or physical initiative that the NPC uses this turn to pursue `wants`. It must be the NPC's own initiative rather than a reaction to the player or environment.
  - `move` examples:
    - Bad: "reacts to the danger", "walks carefully to save mana", "watches the corridor". These are reactions or scenery.
    - Bad: "pretends to praise the blade while actually reassessing attack range". Keep the private reason in `wants` or `refusesToSay` instead of pre-explaining it for the renderer.
    - Bad: "asks again whether the player is coming on Saturday". They already asked; show what they do instead.
    - Good: "writes another name in the empty slot and caps the pen", "cuts in over the player to demand a two-minute halt", "pushes the last piece of cake across the table and says it was bought for her". These are concrete initiatives the renderer can stage.
- `npcOmissions` (`binding`, optional): use this field only when the renderer must know that a present NPC cannot or will not act, such as someone unconscious or restrained.
  - Each entry is `{ actorId, reasonCode, playerSafeNote }`.
  - `reasonCode` must be `unconscious`, `watching-silently`, `blocked-by-threat`, or `not-relevant`.
  - `playerSafeNote` contains only the player-perceivable surface, such as "stands silent by the door", never the secret itself.
  - An NPC cannot appear in both `npcStances` and `npcOmissions`. Each `actorId` must exist and be present in the current scene. Establish remote, phone, or dream presence with `set_scene_presence` first.
- `leadDecision` (`binding`): required when the GM Brief says an NPC leads, omitted when the protagonist leads. `actorId` is that NPC; `decision` is what they have settled, as the protagonist sees or hears it, written as a statement. The same NPC also needs a `move` that puts it into action.
  - Bad: "asks Saber where to go next", "waits for Saber to say something". These hand the decision back.
  - Good: "she will look at the notice board upstairs before resting, and Saber is to stay hidden on the way". If nothing changed, write the next step of the plan already under way.
- `sensoryAnchors` (`free`): 3 to 5 image anchors such as sound, temperature, distance, object, or posture.
- `endWindow` (`binding`): the new actionable situation where the scene stops for the player character. Write one thing that is now in front of them: someone arriving, a job half done, something they notice, a challenge, a danger, a cost, an offer or question made for the first time. Do not stop on a demand that an earlier turn already made. When an NPC leads, stop on their decision already in motion, never on that NPC waiting for the protagonist to decide. A calm scene may stop on a calm moment. Do not enumerate options or phrase it as A versus B. Candidate actions belong only in `suggestedActions`; the tool rejects menu-shaped `endWindow` text.
- `eventWeight`: use `light` for pure transitions or simple confirmations, `normal` by default, and `heavy` for battles, major revelations, or relationship turns needing full process. This is a scene-completeness signal, not a word quota.
- `canonFacts`: only the canon facts the renderer needs this turn: appearance, voice, ability presentation, relationship boundary, or term mapping.
- `suggestedActions` (`free`, optional): 1 to 4 candidate player inputs for the `/choice` UI. Each `submitText` is submitted verbatim as a real player message, so write it as the player's own input text. Drop the grammatical subject: write a bare action phrase (「追上去截住她」「先检查祭坛的裂痕」) instead of fixing a pronoun (「我追上去……」「你先检查……」). Omitting the subject keeps each option person-neutral so it never mismatches the player character's identity, perspective, or gender.
- Meta, OOC, rules, and system-operation turns: set `needsRender: false` and answer through `directReply`.
- Injected prompt blocks such as `settlement_principles`, `mechanical_state`, `presence_impressions`, `prose_continuity`, and `direction_contract` are not player input.

## Quality floor

The packet is the renderer's only current-turn input. Missing settled changes disappear from the player's scene. A vague `move` ("reacts to the danger", "stays alert") makes the NPC inert; write a concrete act or leave the NPC out. Missing `canonFacts` makes the renderer guess canon.
