# DEV PLATFORM

AI destekli, modüler geliştirme çalışma alanı.

## İlk sürüm

Bu depo, platformun web arayüzü ve mimari temelini aşamalı olarak geliştirmek için kullanılacaktır.

## Planlanan stüdyolar

- IDE Studio: çok dilli kod düzenleme, terminal, çalıştırma ve canlı önizleme.
- Error Center: hata toplama, açıklama, AI destekli düzeltme ve yeniden test.
- 3D Studio: Unity sahne ve varlık üretimi, düzenleme ve test.
- Minecraft Studio: mod, eklenti, datapack, harita ve oyun içi test.
- Game Studio: 2D/3D oyun üretimi ve playtest.

## Mimari ilkeler

- Web istemcisi kapansa da sunucuda çalışan kalıcı görev kuyruğu.
- Birden fazla AI sağlayıcısı ve aynı sağlayıcıdan birden fazla hesap.
- Ortak ekip, paralel görev ve karşılaştırmalı AI çalışma modları.
- İzole çalışma alanları, sürümleme, checkpoint, log ve geri alma.
- API anahtarları yalnızca şifreli sunucu tarafı secret storage içinde tutulur.

## Durum

Bu README yalnızca ürün hedeflerini ve başlangıç yönünü tanımlar. Gerçek kimlik doğrulama, AI sağlayıcı bağlantıları, uzak worker'lar ve stüdyo motor entegrasyonları ayrıca uygulanıp test edilmelidir.
