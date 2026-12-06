# DEV PLATFORM

AI destekli, modüler geliştirme çalışma alanı.

## Stüdyolar

- IDE Studio: çok dilli kod düzenleme, terminal, çalıştırma ve canlı önizleme.
- Error Center: hata toplama, açıklama, AI destekli düzeltme ve yeniden test.
- 3D Studio: Unity sahne ve varlık üretimi, düzenleme ve test.
- Minecraft Studio: mod, eklenti, datapack, harita ve oyun içi test.
- Game Studio: 2D/3D oyun üretimi ve playtest.

## Mimari

- React + TypeScript web istemcisi.
- Express + TypeScript API.
- PostgreSQL ile kalıcı proje ve görev kayıtları.
- Redis + BullMQ ile kalıcı arka plan görev kuyruğu.
- Ayrı worker süreci; retry/backoff ve stalled-job kurtarma.
- Docker Compose ile yerel PostgreSQL, Redis, API ve worker kurulumu.

## Yerel backend kurulumu

1. `.env.example` dosyasını `.env` olarak kopyala ve güçlü bir `API_TOKEN` ile PostgreSQL parolasını değiştir.
2. `docker compose up --build` komutunu çalıştır.
3. API sağlık kontrolü: `http://localhost:4000/health`.
4. Ayrıntılı uç noktalar ve istek örnekleri için [apps/api/README.md](apps/api/README.md) dosyasına bak.

API uçları `/api/*` altında Bearer token ister. Bu token yalnızca ilk geliştirme aşaması içindir; çok kullanıcılı üretim kimlik doğrulaması değildir.

## Geliştirme durumu

**Uygulanan temel:** web arayüz iskeleti, API sağlık kontrolü, proje kayıt uçları, PostgreSQL şeması, Redis/BullMQ görev kuyruğu, worker yaşam döngüsü ve Docker Compose.

**Henüz uygulanmayanlar:** GitHub OAuth ve yerel kullanıcı hesapları, çok kiracılı kullanıcı/yetki modeli, AI sağlayıcı bağlantıları ve şifreli secret yönetimi, gerçek AI ajan orkestrasyonu, güvenli izole kod çalıştırma, IDE terminali/debugger, Error Center düzeltme akışı, Unity/Minecraft/Game motor yürütücüleri, uzak GPU worker'ları ve web arayüzünün API'ye bağlanması.

Worker, yürütücüsü henüz eklenmemiş görevleri `blocked` durumuna alır; çalıştırılmamış işi başarılı göstermez.

## Güvenlik notu

Bu yerel geliştirme altyapısını internete açık üretim ortamına doğrudan dağıtma. OAuth, kullanıcı bazlı erişim denetimi, rate limit, şifreli secret store, izole sandbox, kaynak kotaları, ağ çıkış kısıtları, denetim kayıtları ve yedekleme tamamlanmalıdır.
