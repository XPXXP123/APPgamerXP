import type { CapacitorConfig } from '@capacitor/cli'

// Android: androidScheme 'http' + cleartext evita bloqueio de Mixed Content ao
// falar com o Place via Tailscale/LAN (http://100.x.y.z:4646 e 192.168.x.y).
// O servidor Place aceita as origens http(s)://localhost e capacitor://localhost.
const config: CapacitorConfig = {
  appId: 'com.gamerxp.mobile',
  appName: 'GamerXP Mobile',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    cleartext: true
  }
}

export default config
