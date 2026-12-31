# AR Tag 2v2

Browser laser tag for iPhone and Android. Your phone's camera is the scope and real people are the players. Up to 4 a side.

## Play

1. Open the page in Safari or Chrome. One person taps **Create a game**.
2. Everyone else scans the QR code or types the 4-letter code, then picks a team.
3. Any clothes work, as long as everyone looks different. Scan each player once: they stand about 10 feet back and turn all the way around for 12 seconds.
4. Pick a weapon, then the host starts the match. At zero health you're out for 6 seconds.

Each point of damage is worth 1 point, and tagging someone out adds 50. The team with the most points wins.

The host's phone referees the match, so keep its screen on and the page open.

Play in a yard, gym or house you have permission to use. Walk, look up often, and stay clear of roads, stairs and bystanders.

## Team voice

Tap **Turn on team voice** in the lobby or **Voice** in the match. Only teammates are connected, phone to phone. Use earbuds.

## Playing outside

Pick an outside play area and stand in the middle of it when you press Start. Each phone checks its own GPS and stops firing when its player leaves the circle. Put every phone on one phone's hotspot if there's no shared Wi-Fi.

Realistic gunfire sounds can alarm neighbors. Use an earbud or switch to the toy blaster sounds.

## Make it yours

- **Weapons:** edit the numbers in `weapons.js`.
- **3D models:** export a `.glb` from Blender and list it in `MODELS` at the top of `viewmodel.js`.
- **Your own recordings or music:** add the files to this folder and list them in `FILES` at the top of `audio.js`.

## How it works

| File | Job |
| --- | --- |
| `vision.js` | Finds people (MediaPipe Pose and Object Detector), tests shots against their outline, and names them by marker or clothing |
| `net.js` | Phone-to-phone links (PeerJS/WebRTC). The host decides health, score and time |
| `weapons.js` | Damage, range, recoil, ammo and reload for each weapon |
| `viewmodel.js` | The 3D weapon in your hands (three.js) |
| `audio.js` | Weapon sounds and the match music |
| `voice.js` | Team voice chat |
| `game.js` | Screens, controls, sound and drawing |

Camera frames are processed on the phone and are never sent to other players.

## Options

- `?cpu=1` runs the player finder without the graphics chip. Try it if a phone never outlines anyone.
- `?broker=host:port` uses your own PeerJS server for matchmaking instead of the free public one.

The camera only works over https, or on localhost.
