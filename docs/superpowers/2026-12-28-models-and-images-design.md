# Models and images

**Model.** One choice for the whole app, kept in `model.json` beside the sessions and used from the next message on. The list comes from Venice each time the picker opens. It has every text model that is not offline, including ones this account may be refused. Models without tools are marked chat only and are sent none; ones in secure hardware and ones being retired are marked too. Pip does not check the hardware's proof or encrypt prompts himself. Each entry shows its privacy type, whether it sees images, its context size and its price. `VENICE_MODEL` still wins when set, and the picker then refuses to change it.

**Images.** Paste, drop or choose them. The page shrinks each to 2,000 pixels at most and turns it into a JPEG, which also strips hidden details such as location. Files live in `images` beside the sessions; a message holds only their names. Models limit how many images they accept, so the newest ones are sent and older ones become a short note.

**Smaller models.** Compaction starts at 150,000 tokens or 60% of the model's context, whichever comes first. Moving a very long chat to a model too small to hold it fails; compact it before switching.

Not included: a model per session, reasoning settings, Pip opening image files in the project himself, deleting old images.
