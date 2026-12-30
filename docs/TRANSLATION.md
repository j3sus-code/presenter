# Languages

Settings > language: English or Mongolian. On a first start it follows the system: Mongolian on a Mongolian computer, otherwise English.

- Code writes English and wraps it: `t('Go live')`, `t('Delete "{name}"?', { name })`, `tn(n, '{n} slide', '{n} slides')`. The English text is the key; use literals only, so the completeness test can find them.
- Dictionaries: `mn-shared.ts` (architect), `mn-engine.ts` (main process), `mn-ui.ts` (interface). A unit test fails if a text used in the code has no Mongolian.
- **Not translated:** what people typed, song and Bible content, names of translations and fonts, file formats, log files.
- Built-in theme names and seeded names are translated when shown, not in the database. New section labels are written in the current language.
- Dates and numbers: `Intl` with `locale()`.
- Mongolian runs 20–40% longer than English. Controls must survive that; nothing is cut off at 1100×700.

## Glossary

Address the operator politely and briefly. Buttons are verbal nouns (Хадгалах, Устгах), as on phones and Windows in Mongolian.

| English | Mongolian | English | Mongolian |
|---|---|---|---|
| Song, lyrics | Дуу, дууны үг | Go live / Send slide | Дэлгэцэнд гаргах / Слайд гаргах |
| Verse (song) | Бадаг | On air | Дэлгэцэнд |
| Verse (Bible) | Эшлэл | Off air | Гараагүй |
| Chapter, book | Бүлэг, ном | Not showing | Харагдахгүй байна |
| Chorus, bridge | Дахилт, гүүр | Selected, next, previous | Сонгосон, дараах, өмнөх |
| Arrangement | Дуулах дараалал | Black, clear, logo, restore | Хар, арилгах, лого, сэргээх |
| Presentation | Үзүүлэн | End | Дуусгах |
| Service, Service Planner | Цуглаан, Цуглааны төлөвлөгөө | Audience window | Үзэгчдийн цонх |
| Announcement | Зарлал | Display | Дэлгэц |
| Media library | Медиа сан | Message (over a slide) | Мэдэгдэл |
| Theme, Templates | Загвар | Countdown, sermon timer | Тоолуур, номлолын цаг |
| Background | Дэвсгэр | Background music | Дэвсгэр хөгжим |
| Settings | Тохиргоо | Backup, restore | Нөөц хуулбар, сэргээх |
| Save, delete, cancel | Хадгалах, устгах, болих | Update live | Дэлгэцийг шинэчлэх |

The wording was written by Claude and needs review by a Mongolian speaker before release.
