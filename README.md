# DEV PLATFORM

AI destekli modüler geliştirme platformu. Ortak hesap, proje, AI bağlantıları ve kalıcı görev altyapısının üzerinde uzmanlaşmış stüdyolar çalışacak şekilde tasarlanıyor.

## Çalışan çekirdek

- E-posta/parola hesabı ve GitHub OAuth ile oturum açma.
- Ayrı `repo` kapsamlı GitHub bağlantısı; birden fazla GitHub hesabını bağlama, repo listeleme, metin dosyalarını projeye import etme ve commit push etme.
- Hesap kapsamlı proje kayıtları ve proje kaynak dosyaları.
- OpenAI, Anthropic, Google Gemini ve OpenAI uyumlu sağlayıcı bağlantıları; API anahtarları AES-256-GCM ile şifrelenir.
- Redis + BullMQ görev kuyruğu, ayrı worker süreci, retry ve stalled-job kurtarma.
- Proje başına kalıcı AI sohbet geçmişi; başka cihazda açıldığında son 200 mesaj yüklenir. Arka plan AI görevinin kullanıcı isteği ve tamamlanan yanıtı aynı proje konuşmasına bağlanır.
- IDE Studio'da yerel Monaco editörüyle sözdizimi renklendirme, çoklu dil dosyası modeli, Ctrl+S kaydetme / Ctrl+Enter çalıştırma ve çok dosyalı Node.js 22 / Python 3.12 proje yürütme.
- 3D Studio Unity sahne workbench: 80'e kadar GameObject (Cube, Sphere, Capsule, Cylinder, Plane, Light, Camera), isometrik tarayıcı Scene View, Hierarchy ve Inspector üzerinden position/rotation/scale/color düzenleme; proje dosyası revizyonlarına scene.json, Unity Editor importer, Packages ve ProjectSettings iskeleti kaydetme, kalıcı worker doğrulaması ve TAR dışa aktarma.
- Proje dosyası geçmişi: son 50 revizyonu listeleme ve eski revizyonu yeni sürüm olarak geri yükleme.
- Çoklu AI görev modları: tekli, paralel, karşılaştırmalı ve ekip (planla, uzman katkıları al, sentezle). Çıktılar görev geçmişinde saklanır; ajanlar dosyalara otomatik yazmaz.
- Error Center'da başarısız görevleri birden fazla seçili AI bağlantısına paralel inceletme; her AI'nın bağımsız kod düzeltme taslağını önce/sonra karşılaştırma, ayrı ayrı onaylama ve onaylı değişiklikleri yeni dosya revizyonları olarak uygulama.
- Minecraft Studio Java datapack iş akışı: sürüm/format seçimi, `pack.mcmeta` ve örnek `load` / `tick` / `hello` fonksiyonları üretimi, proje revizyonlarına kaydetme, kalıcı worker üzerinde statik doğrulama ve ZIP dışa aktarma.
- Minecraft Studio katmanlı voxel harita editörü: izometrik 3D önizleme, hücreye tıklayarak blok seçme/yerleştirme/silme, 32×32 hücre ve 8 yükseklik katmanı, güvenli datapack üretimi, kalıcı doğrulama ve EULA onaylı gerçek Minecraft test istemcisi.
- Minecraft Studio Resource Pack iş akışı: Minecraft Java 26.3 / format 97.1 `pack.mcmeta`, item modeli, dil dosyası, ortak 16×16 PNG texture, kalıcı doğrulama ve kök dizinde `pack.mcmeta` olan ZIP dışa aktarma.
- Minecraft Studio Fabric 26.3 mod akışı: Java 25 başlangıç projesi, yapılandırılabilir özel Paiy kılıcı (malzeme, saldırı hasarı/hızı, isteğe bağlı dayanıklılık), savaş sekmesi, item modeli/çevirisi ve 16×16 PNG texture, izole JDK 25/Gradle 9.9.3 worker derlemesi ve JAR artifact indirme.
- Minecraft Studio Fabric 26.3 gerçek test akışı: kullanıcı EULA onayı sonrası izole geçici Fabric sunucusu açılır, mod ve Fabric API yüklenir; 26.3 protokolünü destekleyen yalıtılmış otomatik istemci bağlanıp dünyaya spawn olur ve Paiy kılıcının kayıtlı olduğu kontrol edilir. Sunucu/istemci logları ve test raporu kalıcı göreve, test edilmiş JAR ve JSON raporu artifact alanına kaydedilir; geçici konteyner, ağ ve volume temizlenir.

- IDE Studio canlı önizleme: HTML/CSS/JS projeleri kaydedilmemiş editör içeriğiyle yan panelde, `allow-scripts` sandbox iframe içinde anında görüntülenir.
- Game Studio: HTML5 Canvas üzerinde 2D platform ve yukarıdan görünümlü macera şablonları; Play/Test, FPS ve konsol/hata telemetrisi, klavye/dokunmatik kontroller. AI ile dosya önerileri önce/sonra farkı ve kullanıcı onayıyla uygulanır. Unity/Godot oyun yürütücüsü ve 3D oyun testi henüz yok.
- Game Studio AI ile oyun geliştirme: doğal dilde istek → seçilen AI bağlantısı mevcut `html/css/js` dosyaları için tam dosya taslağı üretir → önce/sonra karşılaştırma → onayla ise yeni dosya revizyonu olarak uygulanır ve oyun otomatik yeniden yüklenir. Onaylanana kadar dosyalar değişmez; dosya değişmişse öneri `stale` olur. Uç nokta: `POST /api/projects/:id/game-edit`.
- Görev kontrolü: sırada bekleyen görevler duraklatılabilir, devam ettirilebilir veya iptal edilebilir (`POST /api/tasks/:id/pause|resume|cancel`). Çalışmakta olan görevler şimdilik duraklatılamaz/iptal edilemez.
- Proje yedekleri: elle yedek alma, AI değişikliği onaylanmadan önce ve geri yüklemeden önce otomatik yedek, en fazla 30 yedek/proje, 5 MB sınırı; geri yükleme dosyaları yeni revizyon olarak yazar ve yedekte olmayan dosyaları silmez (`/api/projects/:id/backups`). Yedekler veritabanında tutulur; harici nesne depolamaya henüz kopyalanmaz.
- IDE etkileşimli terminal: xterm.js + WebSocket (`/ws/terminal`). Her oturum, proje dosyalarının geçici kopyasıyla yeni bir sandbox konteynerinde `sh` açar (Node 22 veya Python 3.12 imajı; kullanıcı `65534`, tüm capability'ler kapalı, ağ kapalı, 256 MB, 64 süreç). Kullanıcı başına 2, toplam 10 eşzamanlı oturum; 10 dk toplam ve 2 dk hareketsizlik sınırı; 20 MB çıktı sınırı. Kimlik doğrulama oturum çerezi ile yapılır ve cross-site WebSocket saldırılarına karşı `Origin` yalnızca `CORS_ORIGIN` listesindeyse kabul edilir. Terminalde yapılan dosya değişiklikleri geçici kopyadadır ve projeye kaydedilmez. Reverse proxy kullanıyorsanız `/ws/terminal` için WebSocket upgrade'e izin verin.

## IDE sandbox

Her çalıştırma yeni geçici konteynerde yürütülür. Varsayılan kısıtlar: 20 saniye, 256 MiB, 1 CPU, 64 süreç; proje kodu root olmayan `65534:65534` kullanıcıyla, tüm Linux capability'leri kaldırılmış, no-new-privileges ve ağ kapalı olarak çalışır. Kaynaklar konteynerin geçici katmanına aktarılır ve ayrıcalıklı hazırlık adımıyla 16 MiB `/tmp` tmpfs alanına kopyalanır; `/workspace` kaynak kopyası çalıştırmadan önce salt okunur yapılır. Kodun yazabileceği `/tmp` 16 MiB, `/var/tmp` 8 MiB ve `/dev/shm` 8 MiB ile sınırlıdır. Konteyner iş bitince bütünüyle silinir. Host dizini mount edilmez ve proje koduna Docker yönetim API'si verilmez.

Worker yalnızca özel kontrol ağı üzerinden Docker engine'e erişir; engine'in internet çıkışı yalnızca Node/Python runtime imajlarını çekmek için ayrı bir ağda bulunur. Yerel geliştirmede varsayılan engine rootless'tur. CI'nın paylaşımlı runner'ı nested user namespace'i engellediğinden yalnızca CI testinde rootful DinD kullanılır; bu geçici CI seçimi production mimarisi değildir. Çalışan proje konteynerlerinin ağı kapalıdır. Rootless DinD dış konteynerde privileged gerektirdiği için bu yerel geliştirme düzenini doğrudan internete açık üretim sunucusu olarak kullanmayın. Üretimde sandbox engine'i ayrı VM/host üzerinde çalıştırın ve host cgroup v2/systemd yapılandırmasında kaynak limitlerini doğrulayın.

Sandbox ağı kapalı olduğundan npm/pip paket indirme şu an yapılmaz. Node/Python standart kütüphaneleri ve kaydedilmiş proje dosyaları kullanılabilir.

## Üretimde e-posta ve GitHub kimlik doğrulaması

E-posta/parola kaydı ve girişi için API ile web servisi aynı HTTPS üretim alan adlarıyla yapılandırılmalıdır. Railway'de API servisinde `CORS_ORIGIN=https://paiy-web-production.up.railway.app`, `FRONTEND_URL=https://paiy-web-production.up.railway.app` ve `COOKIE_SECURE=true`; web servisinde `VITE_API_URL=https://paiy-api-production.up.railway.app` kullanılır.

GitHub OAuth ile giriş için GitHub Developer Settings altında bir OAuth App oluşturun:
- Homepage URL: `https://paiy-web-production.up.railway.app`
- Authorization callback URL: `https://paiy-api-production.up.railway.app/api/auth/github/callback`

GitHub OAuth App'ten alınan Client ID ve Client Secret değerlerini yalnızca Railway API servisinde `GITHUB_CLIENT_ID` ve `GITHUB_CLIENT_SECRET` değişkenleri olarak saklayın. GitHub giriş düğmesi bu iki değişken de tanımlıysa etkinleşir. API `GET /api/auth/providers` uç noktası kullanılabilir sağlayıcı durumunu bildirir.

## Yerel kurulum

1. `.env.example` dosyasını `.env` olarak kopyalayın.
2. `JWT_SECRET`, `ENCRYPTION_KEY` ve `POSTGRES_PASSWORD` alanlarını güçlü değerlerle değiştirin. `ENCRYPTION_KEY` değerini güvenli biçimde yedekleyin.
3. `docker compose up --build` ile PostgreSQL, Redis, API, worker ve rootless sandbox engine servislerini başlatın.
4. Web için proje kökünde `npm install && npm run dev` çalıştırın. Varsayılan adresler web `http://localhost:5173`, API `http://localhost:4000`.
5. API sağlık kontrolü: `http://localhost:4000/health`.

Mevcut veritabanlarında migration dosyalarını sırayla bir kez uygulayın: `002_users_and_project_ownership.sql`, `003_ai_connections.sql`, `004_project_files.sql`, `005_project_file_versions.sql`, `006_github_repo_connections.sql`, `007_ai_change_proposals.sql`, `008_task_heartbeats_logs.sql`, `009_task_checkpoints.sql`, `010_project_ai_conversations.sql` ve `011_project_artifacts.sql` ve `012_task_pause_cancel_and_backups.sql`. Yeni veritabanlarında başlangıç şeması güncel tabloları oluşturur.

## Henüz tamamlanmayan şartname kapsamı

- GitHub tarafında branch seçimi, tam Git clone/pull, merge/rebase, silinen dosyaları uzak depoyla senkronize etme, PR oluşturma ve conflict çözümü. Mevcut import metin dosyalarıyla sınırlıdır; push yalnızca proje dosyalarını yeni commit olarak ekler/günceller.
- Code-OSS kabuk/masaüstü deneyimi, LSP dil sunucuları, ayrı sekme çubuğu (Monaco dosya modelleri mevcut), debugger ve Git arayüzü (HTML canlı önizleme ve sandbox terminali mevcuttur).
- AI görev orkestrasyonu (tekli, paralel, karşılaştırmalı ve ekip modları) çalışır; ancak ajan çıktıları öneri olarak saklanır. Ajanların ayrı branch/worktree üzerinde doğrudan kod üretmesi, çakışma çözümü ve otomatik merge henüz yok.
- Error Center çoklu AI ile bağımsız düzeltme taslakları üretebilir; ancak ayrı Git branch/worktree üzerinde düzeltme, Git diff/merge onayı ve otomatik test/audit trail henüz yok. Onaylı taslaklar ana proje alanına revision geçmişiyle uygulanır; sonrasında test kullanıcı tarafından yeniden başlatılır.
- Unity 3D Studio'da gerçek Unity Editor batchmode/Play Mode, GPU worker, C# script derleme, physics simülasyonu, animation/rig, 3D model/texture asset pipeline ve oyun içi canlı önizleme. Mevcut 3D Studio Unity 2022.3 proje iskeleti, Editor importer, primitive sahne hiyerarşisi, izometrik tarayıcı önizlemesi, Inspector dönüşümleri, kalıcı statik doğrulama ve TAR export sağlar; gerçek Unity runtime değildir. Game Studio yalnızca tarayıcı tabanlı 2D HTML5 oyun şablonunu çalıştırır; Godot/Unity 2D/3D motor yürütücüleri henüz yoktur.
- Minecraft tarafında NeoForge mod derleme, Paper plugin üretimi, serbest biçimli 3D dünya/schematic editörü, mevcut dünyayı seçip düzenleme, boss/NPC davranış laboratuvarı, zengin eşya üretim araçları ve grafik Minecraft istemcisi/WebRTC canlı görüntü aktarımı. Mevcut katmanlı harita editörü ızgara tabanlı yeni datapack üretir; mevcut dünya terrain/biome düzenlemesi veya grafik oyun görüntüsü sunmaz. Gerçek sunucu testi Fabric 26.3 üzerinde başsız protokol istemcisiyle harita fonksiyonunu çalıştırıp bir hedef bloğu okur; mod testinde özel eşya kaydını doğrular.
- AI ajan adımları için kalıcı checkpoint, worker heartbeat, görev logları ve başarısız görevleri yeniden kuyruğa alma uygulanmıştır. Çalışan görevleri duraklatma/iptal etme, genel workspace checkpoint-restore ve object storage henüz yok (kuyruktaki görevler için pause/resume/cancel ve proje yedekleri vardır).
 
3D Studio artık Unity sahne manifesti, Editor importer ve proje dışa aktarma üretir; ancak gerçek Unity Editor/Play Mode yürütücüsü henüz bağlı değildir. Game Studio yalnızca tarayıcı tabanlı 2D oyunları çalıştırır. Minecraft Studio'da Java datapack ve katmanlı harita üretimi/statik doğrulama/ZIP dışa aktarma, kullanıcı EULA onayıyla izole Fabric 26.3 sunucu + otomatik istemci üzerinden harita yerleştirme/tek blok probe testi, Resource Pack üretimi/statik doğrulama/ZIP dışa aktarma ve Fabric mod Gradle/JAR üretimi ile mod/özel eşya testi çalışır. NeoForge, Paper plugin, serbest 3D dünya/schematic editörü, mevcut dünya biome/terrain düzenleme, NPC/boss laboratuvarı ve grafik Minecraft istemcisi henüz yoktur. CI; Docker Compose, web/API derlemeleri, API testleri, Node/Python sandbox yürütmesi, datapack ve Resource Pack ZIP akışları ve gerçek Fabric Gradle build/JAR indirme akışını uçtan uca doğrular.

## Üretim güvenliği

Bu geliştirme kurulumunu internete açık ortama doğrudan dağıtmayın. Üretim öncesinde ayrılmış sandbox host/VM, cgroup doğrulaması, rate limits/quotas, audit log, yedekleme, TLS, CSRF koruması, secret management, ağ çıkış politikası ve daha güçlü sandbox (ör. gVisor/Firecracker) gerekir.
