/** Texts of the phone pages (remote, speaker view). Kept apart because this file is sent to the phones. Owned by the GUI builder. */
export const mnNetwork: Record<string, string> = {
  // Connecting
  'Remote for Graceland': 'Graceland удирдлага', 'Speaker view': 'Номлогчийн дэлгэц', 'Code': 'Код', 'Name of this device': 'Энэ төхөөрөмжийн нэр', 'Connect': 'Холбох', 'Connecting…': 'Холбож байна…', 'Connected': 'Холбогдсон', 'No connection': 'Холболтгүй', 'Trying again…': 'Дахин холбож байна…',
  'Type the 6 digits shown in Graceland on the computer, under Settings > Phones and livestream.': 'Компьютер дээрх Graceland программын Тохиргоо > Утас ба шууд дамжуулалт хэсэгт байгаа 6 оронтой тоог бичнэ үү.',
  'That code is not right. Look at the number on the computer again.': 'Код буруу байна. Компьютер дээрх тоог дахин харна уу.', 'Too many wrong codes. Wait one minute, then try again.': 'Буруу код хэт олон удаа орууллаа. Нэг минут хүлээгээд дахин оролдоно уу.',
  'Too many devices are connected. Remove one on the computer first.': 'Хэт олон төхөөрөмж холбогдсон байна. Эхлээд компьютер дээрээс нэгийг нь хасна уу.', 'The computer does not answer. Check that this device is on the same Wi-Fi.': 'Компьютер хариу өгөхгүй байна. Энэ төхөөрөмж ижил Wi-Fi сүлжээнд байгаа эсэхийг шалгана уу.',
  'Android phone': 'Android утас', 'Android tablet': 'Android таблет', 'Browser': 'Хөтөч',
  'No connection to the computer. The buttons work again as soon as it is back.': 'Компьютертэй холбогдохгүй байна. Холбогдмогц товчнууд ажиллана.', 'No connection to the computer. This may be out of date.': 'Компьютертэй холбогдохгүй байна. Энэ мэдээлэл хуучин байж магадгүй.',
  'That did not reach the computer. Press again.': 'Компьютерт хүрсэнгүй. Дахин дарна уу.', 'The slides were changed on the computer. Nothing was sent. Look again, then press.': 'Компьютер дээр слайд өөрчлөгдсөн тул илгээгээгүй. Дахин хараад дарна уу.',
  'Keep this screen on: set the phone\'s screen timeout to its longest, and plug it in if you can.': 'Дэлгэцээ унтраахгүй байлгаарай: утасныхаа дэлгэц унтрах хугацааг хамгийн уртаар тавьж, боломжтой бол цэнэглэгчид залгана уу.', 'Got it': 'Ойлголоо',

  'This device was disconnected on the computer. Type the code to connect again.': 'Энэ төхөөрөмжийг компьютер дээрээс салгасан байна. Дахин холбохын тулд кодыг бичнэ үү.',

  // What is on air
  'Countdown': 'Тоолуур', 'Not showing': 'Харагдахгүй байна',
  'A countdown covers the slide. These words are hidden:': 'Тоолуур слайдыг халхалж байна. Энэ үг харагдахгүй:', 'The audience screen is not showing. Look at the computer. These words are hidden:': 'Үзэгчдийн цонх харагдахгүй байна. Компьютерээ шалгаарай. Энэ үг харагдахгүй:',
  'On air': 'Дэлгэцэнд', 'Off air': 'Гараагүй', 'Black screen': 'Хар дэлгэц', 'Words cleared': 'Үггүй', 'Logo showing': 'Лого харагдаж байна', 'Nothing is on air.': 'Дэлгэцэнд юу ч гараагүй байна.', 'The slides appear here as soon as they are started on the computer.': 'Компьютер дээр эхлүүлмэгц слайдууд энд гарч ирнэ.',
  'The screen is black. These words are hidden:': 'Дэлгэц хар байна. Энэ үг харагдахгүй:', 'The logo is showing. These words are hidden:': 'Лого харагдаж байна. Энэ үг харагдахгүй:', 'Only the background is showing. These words are hidden:': 'Зөвхөн дэвсгэр харагдаж байна. Энэ үг харагдахгүй:', 'Hidden from the congregation right now': 'Одоо чуулганд харагдахгүй байна',
  'Slide {n} of {total}': 'Слайд {n} / {total}', 'Next': 'Дараах', 'Previous': 'Өмнөх', 'This is the last slide.': 'Энэ бол сүүлийн слайд.', 'No words': 'Үггүй', 'video or sound': 'видео эсвэл дуу', 'Message on the screen': 'Дэлгэцийн мэдэгдэл', 'Countdown on the screen': 'Дэлгэцийн тоолуур',
  'All slides': 'Бүх слайд', 'Show': 'Харуулах', 'The list of slides is on its way.': 'Слайдын жагсаалт ирж байна.', 'No slides yet.': 'Слайд алга.',
  'Cover the screen': 'Дэлгэцийг халхлах', 'Black': 'Хар', 'Clear': 'Арилгах', 'Logo': 'Лого', 'Restore': 'Сэргээх',

  // Sermon timer and speaker view
  'Sermon timer': 'Номлолын цаг', 'Start': 'Эхлүүлэх', 'Paused': 'Түр зогссон', 'Nearly over': 'Дуусах дөхсөн', 'Over time': 'Хэтэрсэн', 'Take one minute away': 'Нэг минут хасах', 'Add one minute': 'Нэг минут нэмэх', 'min': 'мин', '{n} min': '{n} мин', 'Go on': 'Цааш', 'Pause': 'Түр зогсоох', 'Stop': 'Зогсоох',
  'No timer': 'Цаггүй', 'Time now': 'Одоогийн цаг', 'Notes': 'Тэмдэглэл', 'Smaller notes': 'Тэмдэглэлийг жижигрүүлэх', 'Larger notes': 'Тэмдэглэлийг томруулах', 'Then: {title}': 'Дараа нь: {title}',
};
