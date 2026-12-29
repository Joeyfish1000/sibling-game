# Call My BS

| Page | Who it's for |
| --- | --- |
| sibling.kaneski.com | Your siblings' phones |
| sibling.kaneski.com/host | The TV or laptop: your slideshow |
| sibling.kaneski.com/remote | Your phone: answers, private notes, Next button |
| sibling.kaneski.com/edit | Add and change slides |

## Put it online (once)

1. Install Node.js (LTS) from nodejs.org.
2. Unzip this folder, open it, right-click an empty spot and choose "Open in Terminal".
3. Run these one at a time:

       npm install
       npx wrangler login
       npx wrangler deploy
       npx wrangler secret put HOST_PIN

   The login opens your browser: use the Cloudflare account that has kaneski.com.
   The last command asks for a PIN. Make up a long one your siblings won't guess.
4. Open sibling.kaneski.com/edit and log in with that PIN.

If deploy says the hostname already has a DNS record, delete the old "sibling"
record in Cloudflare (kaneski.com, DNS) and deploy again.

If PowerShell says scripts are disabled, use Command Prompt instead.

## On the night

1. Open /host on the TV computer, click once for sound, press F for full screen.
2. Open /remote on your phone. Don't let anyone see it: it shows the answers.
3. Your first slide shows with a small QR code beside it. When everyone's in, press Start.

TV keys: right arrow or space = next, left arrow = back, S = scores, F = full screen.
A presentation clicker works too.

After a practice run, press "Restart game" on the remote to clear the points.

## Drawing

- On the remote, tap Draw to get a live copy of the TV you can draw on. Turn your phone sideways for more room.
- Whiteboard switches the TV to a blank board and back. Each slide and the board keep their own drawing.
- Restart game erases all drawings.

## Join question and speed rounds

- Everyone has to get one question about you right before they get in. A miss gives them a different one.
- Start a speed round from the remote: tap two players, or leave spots empty for random.
  First to get 5 right wins 100 points. A wrong answer freezes you for 2 seconds.
- Change the questions at /edit, under "Questions about Joey".

## Scoring

- BS buzzer: +50 if right, -50 if wrong. Change the 50 per story in the editor.
- Joining someone's BS call: half of that, so +25 or -25.
- Next moves on from a story nobody challenged. To reveal it anyway, tap It was TRUE or It was BS first.
- You make the final TRUE or BS call on the remote. The editor only sets your plan.
- Closest number: full points, plus 50% for exactly right.
- Put in order: part of the points for each item in the right spot.
- You can add or remove 50 at any time, and mark a typed answer right yourself.

## Try it on your own computer first

Make a file named .dev.vars containing HOST_PIN=anything, run "npm run dev",
and open http://localhost:8787/edit
