const { execSync } = require('child_process');
const path = require('path');

const PKG = 'com.rovincent.dyspo.staging';
const APK = 'android/stg/app/build/outputs/apk/debug/app-debug.apk';

function run(cmd, cwd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', shell: true, cwd: cwd ? path.join(process.cwd(), cwd) : process.cwd() });
}

function getDevice() {
  const out = execSync('adb devices', { encoding: 'utf8' });
  const devices = out.split('\n').slice(1).map(l => l.trim()).filter(l => l.endsWith('\tdevice')).map(l => l.split('\t')[0]);
  if (devices.length === 0) { console.error('Aucun device Android connecté.'); process.exit(1); }
  if (devices.length > 1) console.warn(`Plusieurs devices détectés, utilisation de ${devices[0]}`);
  console.log(`\n> Device: ${devices[0]}`);
  return devices[0];
}

const DEVICE = getDevice();

run('npm run android-stg');
run('.\\gradlew.bat assembleDebug', 'android/stg');
run(`adb -s ${DEVICE} install -r ${APK}`);
run(`adb -s ${DEVICE} shell monkey -p ${PKG} 1`);
