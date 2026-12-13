# Sürüm Notları — Xbox İndirim Takip

Her güncellemede sürüm artırılır ve bu dosyaya kayıt eklenir.


## 1.15.1

- Üçüncü taraf okuma anahtarları keys.js dosyasına taşındı; depoya girmiyor, keys.example.js şablonu eklendi.
- Anahtar yoksa inceleme puanı istekleri atlanır, eklenti geri kalanı normal çalışır.

## 1.15.0

- Sepet bütçesi (gelişmiş panel): kartlardaki ve oyun penceresindeki 🛒 düğmesiyle oyunlar sepete eklenir (takip listesinden ayrı).
- Sepet paneli: toplam, normal fiyatla toplam, tasarruf (% ile), bütçe girişi ve kalan/aşan tutar.
- Bütçe aşılırsa öneri: bütçeye sığanlar ✓ ile işaretlenir (önce abonelikte olmayanlar, sonra indirimi en erken bitenler, sonra en yüksek indirimliler).
- Her satırda indirim, bitişe kalan süre, "Rekor düşük" rozeti, abonelik etiketi, indirimde değilse tahmini indirim tarihi ve sepete eklendiğinden beri fiyat değişimi (↓/↑).
- Özet: kaç oyun indirimde / değil / abonelikte; abonelikteki oyunların satın almadan oynanabilir tutarı.
- Listeyi mağaza bağlantılarıyla metin olarak kopyalama; sepeti boşaltma.

## 1.14.0

- Fiyat geçmişi grafiği: gelişmiş paneldeki oyun penceresinde basamaklı fiyat grafiği (kayıtlı en düşük nokta altın, şimdiki fiyat yeşil, normal fiyat kesik çizgi; noktaların üstüne gelince tarih/fiyat/indirim).
- Özet satırı: kayıtlı en düşük fiyat ve tarihi, normal fiyat, kayıt başlangıcı.
- "📉 Rekor düşük / 📉 En düşük" rozeti: şimdiki indirim, kayıtlı önceki indirimlerin hepsinden ucuzsa ya da en düşüğe eşitse gelişmiş panel kartlarında ve xbox.com kartlarında görünür. Önceki kayıtlı indirim yoksa rozet çıkmaz (ilk görülen indirim "rekor" sayılmaz).
- xbox.com ürün sayfası kutusuna "Kayıtlı en düşük" satırı eklendi.
- Düzeltme: xbox.com kartlarında tahmini indirim rozeti puan rozetlerinin üstüne biniyordu (stil sayfasındaki önemli kural satır içi konumu eziyordu).

## 1.13.3

- Gizli sekmeler kaldırıldı: HowLongToBeat oynanış süreleri artık arka plan sekmesi açılmadan doğrudan alınıyor. Sitenin istediği başlıklar bir oturum ağ kuralıyla yalnızca eklentinin kendi isteklerine ekleniyor; kullanıcının HLTB'deki kendi gezintisi etkilenmiyor.
- Günlük klavye/fare listesi güncellemesi PureXbox sayfasını sekme açmadan indirip okuyor. Site koruması engellerse sekme açılmıyor; ayarlarda ve panelde "PureXbox sayfasını bir kez açınca güncellenir" notu çıkıyor.
- Ayarlardaki "listeyi güncelle" önce sekmesiz deniyor, olmazsa sayfayı açıyor.
- Eski sürümlerden kalmış gizli HLTB sekmeleri açılışta kapatılıyor.
- Yeni izin: declarativeNetRequestWithHostAccess (yalnızca howlongtobeat.com istekleri için başlık kuralı).

## 1.13.2

Sağlamlaştırma (yeni özellik yok):
- Arka plan tarama ortasında kapanırsa "yenileniyor" durumu artık takılı kalmıyor; bir dakika sonra yeniden deneniyor.
- Tam tarama yarıda kesilir ya da katalog birden %40'tan fazla küçülürse eski kayıtlar silinmiyor; uyarı panelde ve ayarlarda görünüyor.
- Steam / puan / oynanış önbelleği her oyunda baştan yazılmıyor, en geç 3 sn'de toplu yazılıyor; açık xbox.com sekmeleri artık her yazımda tüm kartları yeniden işlemiyor.
- Steam, Metacritic, OpenCritic ve HowLongToBeat için devre kesici: hız sınırında (429) artan bekleme, erişim reddinde (401/403, anahtar değişmiş olabilir) 6 saat bekleme; durum ayarlarda ve panelde görünüyor.
- Steam ayrıntısı alınamadığında oyun 14 gün "Türkçe yok" diye önbellekte kalmıyor; bir puan kaynağı hata verince olumsuz sonuç 7 gün önbelleğe yazılmıyor.
- Eklenti güncellenince eski sekmede kalan betik kendini durduruyor ("sayfayı yenile" notu); hata üretmeye devam etmiyor.
- Xbox sayfa yapısı değişip oyun listesi bulunamazsa panelde uyarı çıkıyor.
- Ürün sayfası kutusunda oyun adı ve görsel adresleri kaçışlı; açılır pencere ve fırsatlar sayfasında Chrome'un engellediği satır içi onerror kaldırıldı.
- Tarayıcı açılışında abonelik listesi de yükleniyor; önbellek temizlenince çalışan işçi eski veriyi geri yazmıyor.

## 1.13.1

- 'Tümünü yükle' artık arka plan servis çalışanından yürütülüyor; sekme arka planda olsa da yükleme devam ediyor.
- Pasif 'Daha fazla' düğmesi bekleniyor; sayfa büyümesi 15 sn kontrol ediliyor, 8 başarısız denemeden sonra duruyor.
- İlerleme panelde canlı sayı olarak görünüyor; 'Durdur' anında kesiyor.
- Xbox.com host izni eklendi (arka plandan sayfaya müdahale için).

## 1.13.0

- Günlük otomatik güncelleme eklendi: seçilen saatte tam katalog taraması ve klavye/fare listesi (PureXbox) yenilenir; tarayıcı kapalıysa açıldığında çalışır.
- İnceleme puanlarına 10 kaynak eklendi: GameSpot, PC Gamer, Game Informer, Polygon, Destructoid, GamesRadar+, VG247, Guardian, Rock Paper Shotgun, Giant Bomb.
- Ayarlarda 14 puan kaynağı tek tek açılıp kapatılabiliyor; kartta ilk 6 kaynak + kalanların sayısı, gelişmiş panelde tümü gösteriliyor.
- Puan önbelleği şema 2'ye yükseltildi; eski kayıtlar yeni kaynaklarla otomatik yenileniyor.
- Günlük güncelleme saati ve aç/kapat ayarı eklendi.

## 1.12.0

- Popup artık mini panelde seçilen filtreleri uyguluyor: arama, indirim oranı, maks fiyat, takip, GP, klavye/fare, gizli TR, 24 saat/yakında indirim ve gizlenenler.
- Popup listesi 'Yeni eklenenler' olarak en yeni katalog kayıtları ve yeni çıkışlara göre sıralanıyor.
- Aktif filtreler popup'ta kısa bir satırda gösteriliyor; uygun oyun yoksa bilgi mesajı çıkıyor.
- Ürünlere ilk görülme bilgisi eklendi; yeni eklenen oyunlar listede öne çıkıyor.

## 1.11.0

- Kartlarda oynanış süresinin altına oyunun çıkış tarihi eklendi (ör. 25 Şub 2022).
- Gelişmiş panel kartlarında da sürenin altında çıkış tarihi gösteriliyor.
- Yerleşim iki satıra göre sıkıştırıldı; başlık 3 satıra taşarsa meta satırı gizleniyor.

## 1.10.0

- Sayfa içi panel, araç çubuğu popup'ı ve gelişmiş panel sadeleştirildi; yoğun retro görünüm kaldırıldı.
- Sayfa içi panel: tek sıralama seçici, katlanabilir 'Çoklu sıralama' ve 'Diğer filtreler', kısa durum satırı.
- Popup: 6 istatistik kutusu yerine tek özet satırı; 5 kompakt indirim satırı ve 2 düğme.
- Gelişmiş panel: 10 istatistik kutusu tek satıra, 12 sıralama düğmesi tek seçiciye, filtreler 'Filtreler' düğmesi arkasına alındı.
- Xbox 'Tüm oyunlar' sayfasındaki sol filtre rayını gizleyip gösterme düğmesi eklendi; tercih kalıcı.

## 1.9.0

- Oyun adı ile fiyat arasındaki beyaz alana Xbox yıldız puanı ve HowLongToBeat oynanış süresi eklendi.
- Yıldızlar 5 üzerinden doluluk oranıyla gösterilir; süre ana hikâye olarak yazılır, üzerine gelince ana+yan ve %100 süreleri görünür.
- HowLongToBeat verisi kısa ömürlü bir arka plan sekmesiyle alınır ve ~20 saniye sonra sekme otomatik kapanır; süreler 90 gün önbellekte tutulur.
- Gelişmiş panel, popup ve oyun sayfasında süre detayları; oynanış süresine göre sıralama.
- Ayarlara oynanış süreleri aç/kapa ve süre önbelleğini temizleme eklendi.

## 1.8.1

- Puan sorgusu en fazla 60 incelemeye kadar tarıyor; rozetler daha hızlı doluyor.
- Retro temada puan rozetleri de retro biçime uyduruldu.

## 1.8.0

- Kartların üstüne Metacritic, OpenCritic, IGN ve Eurogamer puan rozetleri eklendi (MC/OC/IGN/EG).
- Puanlar oyun başına bir kez çekilip 30 gün önbelleğe alınır; bulunamayan puanlar 7 gün sonra yeniden denenir.
- İnceleme puanına göre sıralama; gelişmiş panel, popup ve oyun sayfasında puan gösterimi.
- Ayarlara 'İnceleme puanları' aç/kapa ve puan önbelleğini temizleme eklendi.
- Tahmini indirim motoru yenilendi: indirim dönemi başlangıçları, medyan aralık, büyük indirim takvimiyle eşleştirme, güven düzeyi ve beklenen indirim yüzdesi.
- Fiyat geçmişi artık ilk taramada da tohumlanıyor; tahminler birkaç yenilemede daha isabetli hale geliyor.

