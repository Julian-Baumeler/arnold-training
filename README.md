# arnold · Training

Interactive 3D muscle viewer for a floor-only bodyweight push/pull program.

Anatomy model: derived from BodyParts3D, © 2008 Life Science Integrated Database Center (DBCLS),
licensed CC BY-SA 2.1 Japan (https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en).
Meshes sourced via https://github.com/Kevin-Mattheus-Moerman/BodyParts3D, selected, simplified and
compressed (meshopt) for the web. `anatomy.glb` is shared under the same CC BY-SA 2.1 JP licence.

## Form animations

`anim.js` rigs a decimated copy of the same BodyParts3D model (`anatomy_anim.glb`, joint landmarks in `joints.json`)
with a 21-bone skeleton and smooth skin weights, and animates all ten floor-only exercises in three.js
(procedural poses + two-bone IK, floor contact solved per frame). Open any exercise with
`#s=<push|pull>&ex=<id>&play=1` (optional `&v=easy|medium|hard`).
