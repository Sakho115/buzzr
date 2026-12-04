-- BUZZR Migration 003: Preloaded 120-Puzzle English Challenge Bank
-- Generated from server/puzzles.mjs (do not edit manually; run scripts/generate-seed-sql.mjs)

insert into public.puzzles (code, category, difficulty, puzzle_content, correct_answer, accepted_answers, explanation, is_active)
values
  ('P001', 'Rebus puzzles', 'Easy', 'STAND
─────
  I', 'I understand', array['understand']::text[], '"I" sits under "STAND" — I understand.', true),
  ('P002', 'Rebus puzzles', 'Easy', 'THE LINES
  READ
THE LINES', 'Read between the lines', array['reading between the lines']::text[], '"READ" is placed literally between "THE LINES".', true),
  ('P003', 'Rebus puzzles', 'Easy', 'MIND
─────
MATTER', 'Mind over matter', '{}'::text[], '"MIND" is positioned over "MATTER".', true),
  ('P004', 'Rebus puzzles', 'Easy', 'HEAD
─────
HEELS', 'Head over heels', '{}'::text[], '"HEAD" is directly over "HEELS".', true),
  ('P005', 'Rebus puzzles', 'Medium', 'CYCLE
CYCLE
CYCLE', 'Tricycle', array['a tricycle', 'three cycles']::text[], 'Three cycles together represent a tricycle.', true),
  ('P006', 'Rebus puzzles', 'Medium', 'MAN
─────
BOARD', 'Man overboard', '{}'::text[], '"MAN" sits over "BOARD" — man overboard.', true),
  ('P007', 'Rebus puzzles', 'Medium', 'G N I K O O L', 'Looking backwards', array['looking back', 'look backwards', 'looking backward']::text[], 'The word "LOOKING" is spelled in reverse.', true),
  ('P008', 'Rebus puzzles', 'Medium', 'FORGIVE  FORGIVE
FORGIVE  FORGIVE
       +
GET  GET  GET  GET', 'Forgive and forget', '{}'::text[], 'Four "GIVE"s and four "GET"s — forgive and forget.', true),
  ('P009', 'Rebus puzzles', 'Medium', 'KNEE
─────
LIGHT', 'Neon light', array['neon lights', 'a neon light']::text[], '"KNEE" is on top of "LIGHT" — knee-on (neon) light.', true),
  ('P010', 'Rebus puzzles', 'Medium', 'P A [WALK] R K', 'A walk in the park', array['walk in the park', 'walk in park']::text[], 'The word "WALK" is inside "PARK" — a walk in the park.', true),
  ('P011', 'Rebus puzzles', 'Hard', 'YOU   JUST   ME', 'Just between you and me', array['between you and me']::text[], '"JUST" sits right between "YOU" and "ME".', true),
  ('P012', 'Rebus puzzles', 'Hard', 'SITTING
───────
THE WORLD', 'Sitting on top of the world', array['on top of the world']::text[], '"SITTING" rests on top of "THE WORLD".', true),
  ('P013', 'Rebus puzzles', 'Hard', 'NEC[PAIN]K', 'Pain in the neck', array['a pain in the neck']::text[], '"PAIN" is inside the word "NECK".', true),
  ('P014', 'Rebus puzzles', 'Easy', 'ONCE
───────
A TIME', 'Once upon a time', '{}'::text[], '"ONCE" is placed upon "A TIME".', true),
  ('P015', 'Rebus puzzles', 'Hard', 'GROUND
──────────────
FEET FEET FEET
FEET FEET FEET', 'Six feet underground', array['6 feet underground', 'six feet under ground']::text[], 'Six copies of "FEET" sit under "GROUND".', true),
  ('P016', 'Wordplay', 'Easy', 'Rearrange all letters of LISTEN to spell a word meaning completely quiet.', 'silent', '{}'::text[], 'LISTEN and SILENT use the exact same six letters.', true),
  ('P017', 'Wordplay', 'Easy', 'Rearrange all letters of EARTH to name a vital organ in the chest.', 'heart', '{}'::text[], 'EARTH rearranges to HEART.', true),
  ('P018', 'Wordplay', 'Easy', 'Add one letter to the start of EAR to name a drop that falls when you cry.', 'tear', array['a tear']::text[], 'Adding T before EAR makes TEAR.', true),
  ('P019', 'Wordplay', 'Easy', 'Remove the first letter of CHAIR to reveal what grows on top of a head.', 'hair', '{}'::text[], 'Dropping C from CHAIR leaves HAIR.', true),
  ('P020', 'Wordplay', 'Medium', 'Rearrange all letters of ANGEL to spell a geometry term for two rays meeting at a corner.', 'angle', array['an angle']::text[], 'ANGEL rearranges to ANGLE.', true),
  ('P021', 'Wordplay', 'Medium', 'What 5-letter English palindrome (reads the same forwards and backwards) is a polite title for a woman?', 'madam', '{}'::text[], 'MADAM reads identically from left to right and right to left.', true),
  ('P022', 'Wordplay', 'Medium', 'What 5-letter English word sounds the exact same if you remove its last four letters?', 'queue', array['a queue']::text[], 'QUEUE is pronounced like the letter Q.', true),
  ('P023', 'Wordplay', 'Medium', 'Change the first letter of COLD to name a precious yellow metal.', 'gold', '{}'::text[], 'Replacing C with G changes COLD into GOLD.', true),
  ('P024', 'Wordplay', 'Medium', 'What 5-letter word becomes "shorter" when you add two letters to the end of it?', 'short', '{}'::text[], 'Adding "er" to SHORT forms SHORTER.', true),
  ('P025', 'Wordplay', 'Medium', 'Rearrange all letters of STOP to name round kitchen vessels used for boiling soup.', 'pots', '{}'::text[], 'STOP spelled backwards gives POTS.', true),
  ('P026', 'Wordplay', 'Hard', 'Rearrange all letters of NIGHT to spell an everyday word meaning an object or item.', 'thing', array['a thing']::text[], 'NIGHT rearranges into THING.', true),
  ('P027', 'Wordplay', 'Hard', 'Add one letter to the start of HERE to spell a word meaning "in that place".', 'there', '{}'::text[], 'Adding T before HERE forms THERE.', true),
  ('P028', 'Wordplay', 'Hard', 'What 7-letter palindrome describes a fast vehicle built for racing on a track?', 'racecar', array['race car']::text[], 'RACECAR reads the same forwards and backwards.', true),
  ('P029', 'Wordplay', 'Easy', 'Change the first letter of LIGHT to get the opposite of day.', 'night', '{}'::text[], 'Changing L to N turns LIGHT into NIGHT.', true),
  ('P030', 'Wordplay', 'Hard', 'Rearrange all 7 letters of TEACHER to spell someone who breaks the rules to win.', 'cheater', array['a cheater']::text[], 'TEACHER and CHEATER contain the exact same seven letters.', true),
  ('P031', 'English idioms', 'Easy', 'Complete the idiom meaning "good luck before a performance": "Break a ___!"', 'leg', '{}'::text[], '"Break a leg" is a theatrical idiom wishing good luck.', true),
  ('P032', 'English idioms', 'Easy', 'Complete the idiom meaning "very easy": "It was a piece of ___."', 'cake', '{}'::text[], '"A piece of cake" describes an effortless task.', true),
  ('P033', 'English idioms', 'Easy', 'Complete the idiom meaning "go to sleep": "Time to hit the ___."', 'hay', array['sack']::text[], '"Hit the hay" (or "hit the sack") means going to bed.', true),
  ('P034', 'English idioms', 'Easy', 'Complete the idiom meaning "feeling slightly unwell": "Feeling under the ___."', 'weather', '{}'::text[], '"Under the weather" means feeling slightly sick or tired.', true),
  ('P035', 'English idioms', 'Easy', 'Complete the idiom meaning "reveal a secret": "Don''t spill the ___!"', 'beans', '{}'::text[], '"Spill the beans" means giving away secret information.', true),
  ('P036', 'English idioms', 'Medium', 'Complete the idiom meaning "face a tough situation bravely": "Bite the ___."', 'bullet', '{}'::text[], '"Bite the bullet" means enduring something difficult with courage.', true),
  ('P037', 'English idioms', 'Medium', 'Complete the idiom meaning "very rarely": "Once in a blue ___."', 'moon', '{}'::text[], '"Once in a blue moon" refers to something that happens rarely.', true),
  ('P038', 'English idioms', 'Medium', 'Complete the idiom meaning "extremely expensive": "It cost an arm and a ___."', 'leg', '{}'::text[], '"An arm and a leg" means a very high price.', true),
  ('P039', 'English idioms', 'Medium', 'Complete the idiom meaning "let a secret slip out": "Let the cat out of the ___."', 'bag', '{}'::text[], '"Let the cat out of the bag" means revealing a hidden fact.', true),
  ('P040', 'English idioms', 'Medium', 'Complete the idiom meaning "work late into the night": "Burn the midnight ___."', 'oil', '{}'::text[], '"Burn the midnight oil" comes from working late by oil lamp.', true),
  ('P041', 'English idioms', 'Medium', 'Complete the idiom meaning "in full agreement": "We are on the same ___."', 'page', '{}'::text[], '"On the same page" means sharing the same understanding.', true),
  ('P042', 'English idioms', 'Hard', 'Complete the idiom meaning "avoid the main point": "Stop beating around the ___."', 'bush', '{}'::text[], '"Beat around the bush" means speaking indirectly instead of being direct.', true),
  ('P043', 'English idioms', 'Hard', 'Complete the idiom meaning "spot an implied meaning": "Read between the ___."', 'lines', '{}'::text[], '"Read between the lines" means sensing unstated meaning.', true),
  ('P044', 'English idioms', 'Hard', 'Complete the idiom meaning "hope inside bad news": "Every cloud has a silver ___."', 'lining', '{}'::text[], '"A silver lining" is a positive aspect inside a setback.', true),
  ('P045', 'English idioms', 'Hard', 'Complete the idiom meaning "blaming the wrong cause": "Barking up the wrong ___."', 'tree', '{}'::text[], '"Barking up the wrong tree" means pursuing a mistaken lead.', true),
  ('P046', 'Riddles', 'Easy', 'I have keys without locks and space without a room. You can enter, yet never go outside. What am I?', 'keyboard', array['a keyboard', 'computer keyboard']::text[], 'A keyboard has keys, a Space bar, and an Enter key.', true),
  ('P047', 'Riddles', 'Easy', 'I have a face and two hands, yet no arms or legs. What am I?', 'clock', array['a clock', 'watch', 'a watch']::text[], 'A clock (or watch) has a dial face and hour/minute hands.', true),
  ('P048', 'Riddles', 'Easy', 'What gets wetter and wetter the more it dries?', 'towel', array['a towel']::text[], 'A towel absorbs water as it dries you off.', true),
  ('P049', 'Riddles', 'Easy', 'What has to be broken before you can use it for cooking?', 'egg', array['an egg']::text[], 'You crack open an egg before cooking it.', true),
  ('P050', 'Riddles', 'Easy', 'I am tall when I am young, and short when I am old. What am I?', 'candle', array['a candle']::text[], 'A candle melts down shorter as it burns.', true),
  ('P051', 'Riddles', 'Medium', 'I have cities without houses, mountains without trees, and water without fish. What am I?', 'map', array['a map']::text[], 'A map depicts cities, mountains, and oceans on paper.', true),
  ('P052', 'Riddles', 'Medium', 'I run without legs, have a mouth without speaking, and have a bed without sleeping. What am I?', 'river', array['a river', 'stream']::text[], 'A river runs in a riverbed toward a river mouth.', true),
  ('P053', 'Riddles', 'Medium', 'What belongs to you, yet other people say and use it far more than you do?', 'name', array['your name', 'my name']::text[], 'Other people call you by your name more often than you say it yourself.', true),
  ('P054', 'Riddles', 'Medium', 'What goes up as soon as the rain comes down?', 'umbrella', array['an umbrella']::text[], 'People open umbrellas upward when rain falls.', true),
  ('P055', 'Riddles', 'Medium', 'The more of me there is, the less you can see. What am I?', 'darkness', array['dark', 'the dark']::text[], 'Greater darkness reduces visibility.', true),
  ('P056', 'Riddles', 'Medium', 'I have a single eye, yet I cannot see at all. What am I?', 'needle', array['a needle', 'sewing needle']::text[], 'Thread passes through the eye of a sewing needle.', true),
  ('P057', 'Riddles', 'Hard', 'Forward I am heavy, backward I am not. What 3-letter word am I?', 'ton', array['a ton']::text[], 'TON is a heavy weight; spelled backwards it is NOT.', true),
  ('P058', 'Riddles', 'Hard', 'I speak without a mouth and hear without ears. I come alive with sound in valleys. What am I?', 'echo', array['an echo']::text[], 'An echo repeats sounds back without having a mouth or ears.', true),
  ('P059', 'Riddles', 'Hard', 'What can fill an entire room completely without taking up any physical space or weight?', 'light', array['sunlight', 'lamp light']::text[], 'Light illuminates a whole room while occupying zero volume.', true),
  ('P060', 'Riddles', 'Hard', 'I have a spine and covers, and leaves filled with words, yet I am not alive. What am I?', 'book', array['a book']::text[], 'A book has a spine, front/back covers, and paper leaves (pages).', true),
  ('P061', 'Hidden words', 'Easy', 'Find a 3-letter domestic pet hidden consecutively inside the word CATAPULT.', 'cat', array['a cat']::text[], 'CAT appears in the first three letters of CATAPULT.', true),
  ('P062', 'Hidden words', 'Easy', 'Find a 3-letter nocturnal bird hidden consecutively inside the word BOWLING.', 'owl', array['an owl']::text[], 'B-[OWL]-ING hides OWL inside.', true),
  ('P063', 'Hidden words', 'Easy', 'Find a 4-letter object in the night sky hidden consecutively inside MUSTARD.', 'star', array['a star']::text[], 'MU-[STAR]-D contains STAR.', true),
  ('P064', 'Hidden words', 'Easy', 'Find a 3-letter part of your head hidden consecutively inside SEARING.', 'ear', array['an ear']::text[], 'S-[EAR]-ING hides EAR.', true),
  ('P065', 'Hidden words', 'Medium', 'Find a 4-letter weather word hidden consecutively inside TRAINING.', 'rain', '{}'::text[], 'T-[RAIN]-ING hides RAIN.', true),
  ('P066', 'Hidden words', 'Medium', 'Find a 4-letter royal title hidden consecutively inside SPEAKING.', 'king', array['a king']::text[], 'SPEA-[KING] ends with KING.', true),
  ('P067', 'Hidden words', 'Medium', 'Find a 4-letter body part hidden consecutively inside CHANDELIER.', 'hand', array['a hand']::text[], 'C-[HAND]-ELIER hides HAND.', true),
  ('P068', 'Hidden words', 'Medium', 'Find a 4-letter precious metal hidden consecutively inside MARIGOLD.', 'gold', '{}'::text[], 'MARI-[GOLD] ends with GOLD.', true),
  ('P069', 'Hidden words', 'Medium', 'Find a 4-letter piece of finger jewelry hidden consecutively inside SPRING.', 'ring', array['a ring']::text[], 'SP-[RING] ends with RING.', true),
  ('P070', 'Hidden words', 'Hard', 'Find a 4-letter farm animal hidden across consecutive letters in: "Send the cargo at once."', 'goat', array['a goat']::text[], 'car-[GO AT] once spells GOAT across the word boundary.', true),
  ('P071', 'Hidden words', 'Hard', 'Find a 4-letter fruit hidden consecutively inside the word DISAPPEAR.', 'pear', array['a pear']::text[], 'DISAP-[PEAR] ends with PEAR.', true),
  ('P072', 'Hidden words', 'Hard', 'Find a 4-letter planet hidden across consecutive letters in: "Omar sat quietly."', 'mars', '{}'::text[], 'O-[MAR S]-at spells MARS across the two words.', true),
  ('P073', 'Common English expressions', 'Easy', 'Fill in the blank: "Actions speak louder than ___."', 'words', '{}'::text[], '"Actions speak louder than words" means deeds matter more than promises.', true),
  ('P074', 'Common English expressions', 'Easy', 'Fill in the blank: "Practice makes ___."', 'perfect', '{}'::text[], 'Repeated effort leads to mastery: "Practice makes perfect."', true),
  ('P075', 'Common English expressions', 'Easy', 'Fill in the blank: "Better late than ___."', 'never', '{}'::text[], '"Better late than never" means arriving late is still better than not coming.', true),
  ('P076', 'Common English expressions', 'Easy', 'Fill in the blank: "Honesty is the best ___."', 'policy', '{}'::text[], '"Honesty is the best policy" advises telling the truth.', true),
  ('P077', 'Common English expressions', 'Medium', 'Fill in the blank: "Time flies when you''re having ___."', 'fun', '{}'::text[], 'Enjoyable hours seem to pass quickly.', true),
  ('P078', 'Common English expressions', 'Medium', 'Fill in the blank: "When in Rome, do as the ___ do."', 'romans', '{}'::text[], 'Adapt to local customs wherever you visit.', true),
  ('P079', 'Common English expressions', 'Medium', 'Fill in the blank: "Don''t judge a book by its ___."', 'cover', '{}'::text[], 'Avoid judging quality based only on outward appearance.', true),
  ('P080', 'Common English expressions', 'Medium', 'Fill in the blank: "The early bird catches the ___."', 'worm', '{}'::text[], 'Starting promptly gives you the first advantage.', true),
  ('P081', 'Common English expressions', 'Medium', 'Fill in the blank: "Two heads are better than ___."', 'one', '{}'::text[], 'Collaborating solves problems better than working alone.', true),
  ('P082', 'Common English expressions', 'Hard', 'Fill in the blank: "A stitch in time saves ___."', 'nine', array['9']::text[], 'Fixing a small problem early prevents much larger work later.', true),
  ('P083', 'Common English expressions', 'Hard', 'Fill in the blank: "Curiosity killed the ___."', 'cat', '{}'::text[], 'A classic proverb warning against reckless meddling.', true),
  ('P084', 'Common English expressions', 'Hard', 'Fill in the blank: "Look before you ___."', 'leap', '{}'::text[], '"Look before you leap" advises checking risks before acting.', true),
  ('P085', 'Vocabulary', 'Easy', 'What 6-letter word starting with M is the direct antonym of ANCIENT?', 'modern', '{}'::text[], 'MODERN refers to present or recent times, opposite of ancient.', true),
  ('P086', 'Vocabulary', 'Easy', 'What 7-letter word starting with F means "easily broken or delicate"?', 'fragile', '{}'::text[], 'FRAGILE describes objects that break easily.', true),
  ('P087', 'Vocabulary', 'Easy', 'What 6-letter word starting with A means "a person who writes books"?', 'author', '{}'::text[], 'An AUTHOR writes books, articles, or literary works.', true),
  ('P088', 'Vocabulary', 'Easy', 'What 7-letter noun starting with C means "bravery when facing fear or danger"?', 'courage', '{}'::text[], 'COURAGE is mental or moral strength in the face of fear.', true),
  ('P089', 'Vocabulary', 'Medium', 'What 8-letter adjective starting with E means "extremely large in size or amount"?', 'enormous', '{}'::text[], 'ENORMOUS means huge or extraordinarily great in scale.', true),
  ('P090', 'Vocabulary', 'Medium', 'What 9-letter word starting with B describes someone fluent in two languages?', 'bilingual', '{}'::text[], 'BILINGUAL comes from bi- (two) + lingua (tongue/language).', true),
  ('P091', 'Vocabulary', 'Medium', 'What 9-letter adjective starting with E means "lasting for a very short time"?', 'ephemeral', '{}'::text[], 'EPHEMERAL describes things that are fleeting or short-lived.', true),
  ('P092', 'Vocabulary', 'Medium', 'What 9-letter adjective starting with A means "unclear or open to multiple interpretations"?', 'ambiguous', '{}'::text[], 'AMBIGUOUS statements can be understood in more than one way.', true),
  ('P093', 'Vocabulary', 'Medium', 'What 9-letter noun starting with N means "a sentimental longing for the past"?', 'nostalgia', '{}'::text[], 'NOSTALGIA is a warm, bittersweet yearning for earlier times.', true),
  ('P094', 'Vocabulary', 'Hard', 'What 10-letter adjective starting with U means "present or found everywhere"?', 'ubiquitous', '{}'::text[], 'UBIQUITOUS describes something seeming to exist everywhere at once.', true),
  ('P095', 'Vocabulary', 'Hard', 'What 8-letter adjective starting with E means "fluent, persuasive, and expressive in speech"?', 'eloquent', '{}'::text[], 'ELOQUENT speakers express ideas clearly and persuasively.', true),
  ('P096', 'Vocabulary', 'Hard', 'What 9-letter adjective starting with R means "able to recover quickly from setbacks"?', 'resilient', '{}'::text[], 'RESILIENT people or systems bounce back swiftly from difficulty.', true),
  ('P097', 'Spelling challenges', 'Easy', 'Type the correctly spelled word: NECESARY or NECESSARY?', 'necessary', '{}'::text[], 'NECESSARY has one C and two Ss (one Collar, two Sleeves).', true),
  ('P098', 'Spelling challenges', 'Easy', 'Type the correctly spelled word: SEPARATE or SEPERATE?', 'separate', '{}'::text[], 'SEPARATE has "a rat" in the middle: S-E-P-A-R-A-T-E.', true),
  ('P099', 'Spelling challenges', 'Easy', 'Type the correctly spelled word: DEFINITELY or DEFINATELY?', 'definitely', '{}'::text[], 'DEFINITELY comes from the root FINITE — no "A" inside.', true),
  ('P100', 'Spelling challenges', 'Medium', 'Type the correctly spelled word: ACCOMMODATE or ACCOMODATE?', 'accommodate', '{}'::text[], 'ACCOMMODATE has double C and double M.', true),
  ('P101', 'Spelling challenges', 'Medium', 'Type the correctly spelled word: EMBARRASS or EMBARASS?', 'embarrass', '{}'::text[], 'EMBARRASS takes double R and double S.', true),
  ('P102', 'Spelling challenges', 'Medium', 'Type the correctly spelled word: OCCURRENCE or OCCURENCE?', 'occurrence', '{}'::text[], 'OCCURRENCE has double C and double R.', true),
  ('P103', 'Spelling challenges', 'Medium', 'Type the correctly spelled word: RHYTHM or RYTHM?', 'rhythm', '{}'::text[], 'RHYTHM starts with R-H and has two H letters.', true),
  ('P104', 'Spelling challenges', 'Hard', 'Type the correctly spelled word: CONSCIENTIOUS or CONSIENTIOUS?', 'conscientious', '{}'::text[], 'CONSCIENTIOUS keeps the "science" cluster S-C-I.', true),
  ('P105', 'Spelling challenges', 'Hard', 'Type the correctly spelled word: MILLENNIUM or MILLENIUM?', 'millennium', '{}'::text[], 'MILLENNIUM has double L and double N.', true),
  ('P106', 'Spelling challenges', 'Hard', 'Type the correctly spelled word: MISCHIEVOUS or MISCHIEVIOUS?', 'mischievous', '{}'::text[], 'MISCHIEVOUS has three syllables ending in -VOUS (not -VIOUS).', true),
  ('P107', 'Word associations', 'Easy', 'What single 3-letter word goes before CREAM, CUBE, and BERG?', 'ice', '{}'::text[], 'Ice cream, ice cube, and iceberg.', true),
  ('P108', 'Word associations', 'Easy', 'What single word follows SUN, STAR, and MOON to form compound words?', 'light', '{}'::text[], 'Sunlight, starlight, and moonlight.', true),
  ('P109', 'Word associations', 'Easy', 'What single word goes before BALL, PRINT, and STEP?', 'foot', '{}'::text[], 'Football, footprint, and footstep.', true),
  ('P110', 'Word associations', 'Medium', 'What single word goes before MARK, SHELF, and STORE?', 'book', '{}'::text[], 'Bookmark, bookshelf, and bookstore.', true),
  ('P111', 'Word associations', 'Medium', 'What single word goes before BOW, COAT, and DROP?', 'rain', '{}'::text[], 'Rainbow, raincoat, and raindrop.', true),
  ('P112', 'Word associations', 'Medium', 'What single word goes before TIME, DREAM, and LIGHT?', 'day', '{}'::text[], 'Daytime, daydream, and daylight.', true),
  ('P113', 'Word associations', 'Hard', 'What single word goes before ACHE, LINE, and PHONES?', 'head', '{}'::text[], 'Headache, headline, and headphones.', true),
  ('P114', 'Word associations', 'Hard', 'What single word follows BLACK, WHITE, and CHALK?', 'board', '{}'::text[], 'Blackboard, whiteboard, and chalkboard.', true),
  ('P115', 'Tongue twisters', 'Easy', 'Complete the famous tongue twister: "She sells seashells by the ___."', 'seashore', array['sea shore']::text[], 'The classic ending is "by the seashore".', true),
  ('P116', 'Tongue twisters', 'Easy', 'Complete the tongue twister: "Peter Piper picked a peck of pickled ___."', 'peppers', '{}'::text[], '"Pickled peppers" completes the alliterative line.', true),
  ('P117', 'Tongue twisters', 'Medium', 'Fill in the missing animal name: "How much wood would a ___ chuck if a ___ chuck could chuck wood?"', 'woodchuck', array['wood chuck']::text[], 'A woodchuck (groundhog) is the animal in the rhyme.', true),
  ('P118', 'Tongue twisters', 'Medium', 'Complete the tongue twister: "Betty Botter bought some ___."', 'butter', '{}'::text[], '"Betty Botter bought some butter, but she said the butter''s bitter."', true),
  ('P119', 'Tongue twisters', 'Medium', 'Complete the tongue twister: "Fuzzy Wuzzy was a ___."', 'bear', '{}'::text[], '"Fuzzy Wuzzy was a bear; Fuzzy Wuzzy had no hair."', true),
  ('P120', 'Tongue twisters', 'Hard', 'Complete the classic rapid tongue twister: "Red lorry, ___ lorry."', 'yellow', '{}'::text[], '"Red lorry, yellow lorry" is repeated quickly in diction practice.', true)
on conflict (code) do update set
  category = excluded.category,
  difficulty = excluded.difficulty,
  puzzle_content = excluded.puzzle_content,
  correct_answer = excluded.correct_answer,
  accepted_answers = excluded.accepted_answers,
  explanation = excluded.explanation,
  is_active = excluded.is_active;
