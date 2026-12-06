# DEV PLATFORM

AI destekli, modüler geliştirme çalışma alanı. Platform; ortak proje yönetimi, AI bağlantıları, kalıcı görev kuyruğu ve farklı stüdyo yürütücülerini tek uygulamada birleştirmek üzere geliştiriliyor.

## Şu anda çalışan parçalar

- E-posta/parola ile hesap açma ve oturum açma; GitHub OAuth yapılandırılabilir.
- Kullanıcıya özel proje kayıtları.
- OpenAI, Anthropic, Google Gemini ve OpenAI uyumlu AI bağlantıları. API anahtarları AES-256-GCM ile şifrelenerek saklanır.
- Redis + BullMQ tabanlı kalıcı AI görev kuyruğu ve worker.
- Proje kaynak dosyalarını veritabanına kaydetme ve listeleme.
- IDE Studio ilk yürütme adaptörü: tek dosyalık JavaScript (Node.js 22) ve Python 3.12 çalıştırma.
- Web uygulamasından kodu kuyruğa gönderme, görev durumunu izleme ve çıktıyı görüntüleme.
- Docker Compose yapılandırma kontrolü ve frontend/API TypeScript derlemesi CI içinde doğrulanır.

## IDE sandbox modeli

Her kod çalıştırma işi yeni ve kısa ömürlü konteynerde yürütülür. Varsayılan kısıtlar: 20 saniye, 256 MiB bellek, yaklaşık 1 CPU, 64 süreç; salt okunur kök dosya sistemi, küçük /tmp, tüm Linux capability'lerinin bırakılması, no-new-privileges ve ağ erişiminin kapalı olması. Kullanıcı koduna host dosya sistemi mount edilmez ve Docker yönetim API'si proje konteynerlerine verilmez.

Worker, Docker yönetim API'sine yalnızca Compose içindeki ayrı sandbox ağından erişir. Compose geliştirme ortamı Docker'ın rootless DinD imajını kullanır; bu yaklaşım dış konteynerde privileged gerektirdiğinden üretim ortamında sandbox engine'i ayrı ve ayrılmış bir VM/host üzerinde çalıştırın. Rootless modda konteyner başına CPU/bellek kotalarının fiilen uygulanması host cgroup v2/systemd yapılandırmasına bağlıdır; dağıtım öncesi doğrulanmalıdır.

## Yerel kurulum

1. .env.example dosyasını .env olarak kopyalayın.
2. JWT_SECRET, ENCRYPTION_KEY ve POSTGRES_PASSWORD alanlarını kendinize ait güçlü değerlerle değiştirin. ENCRYPTION_KEY değerini güvenli biçimde yedekleyin.
3. docker compose up --build ile PostgreSQL, Redis, API, worker ve rootless sandbox engine servislerini başlatın.
4. Web arayüzü için proje kökünde npm install && npm run dev çalıştırın. Varsayılan API adresi http://localhost:4000, web geliştirme adresi http://localhost:5173 şeklindedir.
5. API sağlık kontrolü: http://localhost:4000/health.

Mevcut (önceden oluşturulmuş) veritabanlarında aşağıdaki migration dosyalarını sırasıyla bir kez uygulayın: 002_users_and_project_ownership.sql, 003_ai_connections.sql, 004_project_files.sql ve 005_project_file_versions.sql. Yeni veritabanlarında başlangıç şeması tabloları oluşturur.

Ayrıntılı API uç noktaları, örnek istekler ve güvenlik notları için apps/api/README.md dosyasına bakın.

## Henüz tamamlanmayan kapsam

Bu sürüm tam kapsamlı Code-OSS/VS Code IDE değildir. Monaco/Code-OSS editör, çok dosyalı build/toolchain adaptörleri, etkileşimli terminal, debugger, Git arayüzü ve canlı web önizleme sonraki IDE katmanlarıdır. Error Center'ın AI düzeltme/diff/onay akışı, Unity tabanlı 3D Studio, Minecraft gerçek oyun test sunucusu ve Game Studio yürütücüleri de henüz uygulanmadı. Şu anda gerçek kod çalıştırma Node.js ve Python tek dosya örnekleriyle sınırlıdır.

## Üretim güvenliği

Bu geliştirme kurulumunu internete açık ortama doğrudan dağıtmayın. Üretim öncesinde ayrılmış sandbox host/VM, cgroup doğrulaması, kullanıcı başına kota ve hız sınırlaması, audit log, yedekleme, TLS, CSRF koruması, secret management, ağ çıkış politikası ve daha güçlü sandbox (ör. gVisor/Firecracker) gerekir.
