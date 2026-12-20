<div align="center">

<img src="docs/icon.png" alt="ToBeVPN" width="160" height="160" />

# ToBeVPN

**Современный VPN-клиент для Windows, Linux и macOS с подпиской, выбором серверов и встроенными обновлениями.**

[![Latest Release](https://img.shields.io/github/v/release/Shoolife/ToBeVPN-Desktop?display_name=tag&sort=semver&color=4CAF50&label=release)](https://github.com/Shoolife/ToBeVPN-Desktop/releases/latest)
[![Linux](https://img.shields.io/badge/Linux-Ubuntu%2022.04%2B%20%7C%20Debian%2010%2B%20%7C%20Arch%20(glibc%202.35%2B)-3A8DFF)](#)
[![Windows](https://img.shields.io/badge/Windows-10%2B-3A8DFF)](#)
[![macOS](https://img.shields.io/badge/macOS-13%2B-3A8DFF)](#)

</div>

---

## Что это

ToBeVPN — нативный desktop-клиент к VPN-сети с защищённым подключением, управлением подпиской и привязкой устройств. Авторизация через Telegram, серверы с пингом и автовыбором, правила маршрутизации по доменам и IP, VPN на домашнем роутере, статистика трафика и встроенные обновления.

## Скачать

Все файлы — в разделе [**Releases → последний выпуск**](https://github.com/Shoolife/ToBeVPN-Desktop/releases/latest) (блок *Assets* внизу страницы). Вместо `<версия>` в имени файла — номер выпуска, например `1.1.8`.

| Система | Минимальная версия | Какой файл скачать |
|--|--|--|
| 🪟 **Windows** | Windows 10 / 11, 64-бит | `ToBeVPN_<версия>_x64-setup.exe` |
| 🍎 **macOS — Apple Silicon** (M1 и новее) | macOS 13 Ventura | `ToBeVPN_<версия>_aarch64.dmg` |
| 🍎 **macOS — Intel** | macOS 13 Ventura | `ToBeVPN_<версия>_x64.dmg` |
| 🐧 **Ubuntu, Debian, Linux Mint, Astra 1.8** | Ubuntu 22.04, Debian 12, Mint 21 | `ToBeVPN_<версия>_amd64.deb` |
| 🐧 **Astra Linux 1.7 и другие старые системы** | Debian 10 и совместимые | `ToBeVPN_<версия>_amd64_legacy.deb` |
| 🐧 **Arch Linux и производные** (Manjaro, EndeavourOS) | Обновлённая система: glibc 2.35+, webkit2gtk-4.1 | `tobevpn-desktop-<версия>-1-x86_64.pkg.tar.zst` |

Не знаете, какой у вас Mac: меню Apple → «Об этом Mac» → строка «Чип» (Apple M…) или «Процессор» (Intel).

### Установка

- **Windows.** Запустите `setup.exe` и следуйте шагам установщика. Если появится окно «Windows защитил ваш компьютер», нажмите «Подробнее» → «Выполнить в любом случае».
- **macOS.** Откройте `.dmg` и перетащите ToBeVPN в папку «Программы». При первом запуске macOS может сообщить, что не удалось проверить приложение: откройте «Системные настройки» → «Конфиденциальность и безопасность», внизу нажмите «Всё равно открыть» и подтвердите. На macOS 14 и старше достаточно открыть приложение через Control-клик → «Открыть».
- **Ubuntu / Debian / Mint / Astra.** В терминале, в папке со скачанным файлом: `sudo apt install ./ToBeVPN_<версия>_amd64.deb` (для старых систем — файл `_legacy.deb`). Можно и двойным щелчком через центр приложений.
- **Arch.** `sudo pacman -U tobevpn-desktop-<версия>-1-x86_64.pkg.tar.zst`

Дальше приложение обновляется само: о новой версии оно сообщит и установит её после подтверждения.

## Главное

| | |
|--|--|
| 🛡️ **Защищённое подключение** | VLESS + REALITY и Hysteria2, системный VPN через TUN |
| 🖥️ **Windows / Linux / macOS** | Установщик для Windows, `.deb` (в т.ч. сборка для Astra 1.7), пакет для Arch, `.dmg` для Mac на Intel и Apple Silicon |
| 🌍 **Выбор сервера** | Список серверов с пингом и статусом, автоматический выбор лучшего |
| 🧭 **Маршрутизация** | «Всегда напрямую» и «Всегда через VPN» для доменов, IP-адресов и подсетей |
| 🏠 **VPN на роутере** | Подключение роутера с OpenWrt, свой сервер для каждого устройства; проверка модели Keenetic / Netcraze |
| ⏸️ **Пауза в сети роутера** | В сети роутера с VPN — VPN компьютера на паузе, вне её — включается сам |
| 📈 **Статистика** | Сессии, длительность и трафик по дням и часам |
| 🚦 **Тест скорости** | Замер скорости и история замеров |
| 🔐 **Вход через Telegram** | Без пароля, привязка устройства по QR или коду |
| 💳 **Подписка** | Тариф, лимиты, устройства, промокоды и реферальная программа |
| 🔔 **Новости** | Лента объявлений с отметкой непрочитанных |
| 🔁 **Перенос настроек** | Экспорт и импорт настроек с выбором, что сохранить |
| 🔄 **Встроенные обновления** | Проверка и установка с проверкой подписи; «Что нового» после обновления |
| 🔑 **Права на Linux** | После установки VPN и обновления работают без повторных запросов пароля |
| 🌗 **Внешний вид** | Светлая и тёмная темы, RU / EN, автозапуск |
| 🎄 **Новогоднее оформление** | С 1 декабря по 14 января: снег, праздничные анимации, новогодние достижения и итоги года (каждую часть можно выключить) |
| 🛟 **Резервный маршрут** | При недоступности основного бэкенда — автоматический повтор через резервный |

## Скриншоты

<div align="center">
  <table>
    <tr>
      <td align="center"><b>Главный экран</b></td>
      <td align="center"><b>Серверы</b></td>
      <td align="center"><b>Подписка</b></td>
    </tr>
    <tr>
      <td><img src="docs/screenshots/desktop/home.png" alt="Главный экран — ToBeVPN Desktop" width="240" /></td>
      <td><img src="docs/screenshots/desktop/servers.png" alt="Серверы — ToBeVPN Desktop" width="240" /></td>
      <td><img src="docs/screenshots/desktop/subscription.png" alt="Подписка — ToBeVPN Desktop" width="240" /></td>
    </tr>
    <tr>
      <td align="center"><b>Статистика</b></td>
      <td align="center"><b>Роутер</b></td>
      <td align="center"><b>Маршрутизация</b></td>
    </tr>
    <tr>
      <td><img src="docs/screenshots/desktop/stats.png" alt="Статистика — ToBeVPN Desktop" width="240" /></td>
      <td><img src="docs/screenshots/desktop/router.png" alt="Роутер — ToBeVPN Desktop" width="240" /></td>
      <td><img src="docs/screenshots/desktop/routing.png" alt="Маршрутизация — ToBeVPN Desktop" width="240" /></td>
    </tr>
    <tr>
      <td align="center"><b>Тест скорости</b></td>
      <td align="center"><b>Рефералы</b></td>
      <td align="center"><b>Настройки</b></td>
    </tr>
    <tr>
      <td><img src="docs/screenshots/desktop/speedtest.png" alt="Тест скорости — ToBeVPN Desktop" width="240" /></td>
      <td><img src="docs/screenshots/desktop/referrals.png" alt="Рефералы — ToBeVPN Desktop" width="240" /></td>
      <td><img src="docs/screenshots/desktop/settings.png" alt="Настройки — ToBeVPN Desktop" width="240" /></td>
    </tr>
  </table>
</div>

## Безопасность

- Backend-хосты не хранятся в исходниках — подставляются при сборке.
- Сетевые запросы ограничены конкретным списком разрешённых хостов.
- Auth/session токены хранятся в системном keyring.
- Обновления проверяются по цифровой подписи.
- Системный VPN на Linux работает через ограниченные polkit-helpers без постоянных запросов пароля.

## Связанные репозитории

- **Android-клиент:** [ToBeVPN-Android](https://github.com/Shoolife/ToBeVPN-Android) — нативный Android-клиент
- **Android TV-клиент:** [ToBeVPN-TV](https://github.com/Shoolife/ToBeVPN-TV) — Android TV / приставки и LG webOS

## Roadmap

- [x] Версия для macOS
- [ ] Установка VPN на роутеры Keenetic / Netcraze

## Contributing

Issue welcome. PR — лучше предварительно обсудить через issue. Коммиты — present tense, conventional commits не обязательны но приветствуются.

## Лицензия

Проприетарное приложение. Исходный код предоставляется для прозрачности и self-host'инга — коммерческое использование/перепродажа запрещены.

---

<div align="center">
  <sub>Сделано с ❤️ командой <b>ToBeVPN × Meow VPN</b></sub>
</div>
