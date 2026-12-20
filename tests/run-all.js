const { execFileSync } = require('child_process');
const path = require('path');

const tests = [
  'p0-spike.test.js',
  'p1-skeleton.test.js',
  'p2-home.test.js',
  'p3-record.test.js',
  'p4-accounts.test.js',
  'p5-recurring.test.js',
  'p6-stats.test.js',
  'p7-backup.test.js',
  'p8-billimport.test.js',
  'p9-media.test.js',
  'p10-acceptance.test.js',
  'p11-storage.test.js',
  'p12-category.test.js',
  'p13-time.test.js',
  'p14-picker.test.js',
  'p15-accounts-edit.test.js',
  'p16-liability-types.test.js',
  'p17-modal.test.js',
  'p18-backup-ux.test.js',
  'p19-ledgers.test.js',
  'p20-recurring-calendar.test.js',
  'p21-custom-currency.test.js',
  'p22-type-delete.test.js',
  'p23-mine-cards.test.js',
  'p24-save-location.test.js',
  'p25-month-projected.test.js',
  'p27-loan-column.test.js',
  'p28-loan-account.test.js',
  'p29-partial-repay.test.js',
  'p30-repay-flow.test.js',
  'p31-close-autosave.test.js',
  'p32-backup-file.test.js',
  'p33-v2-data.test.js',
  'p34-autobook.test.js',
  'p35-budget.test.js',
  'p36-ai.test.js',
  'p37-ocr.test.js',
  'p38-native-bridge.test.js',
  'p39-android-shell.test.js',
  'p40-autobook-card.test.js',
  'p41-add-back-home.test.js',
  'p42-cloud-sync.test.js',
  'p43-tx-label.test.js',
  'p44-account-ui.test.js',
  'p45-cloud-functions.test.js',
  'p46-cloud-batch.test.js',
  'p47-legal.test.js',
  'p48-code-login.test.js',
  'p49-deploy-config.test.js',
  'p50-http-e2e.test.js',
  'p51-account-off.test.js',
  'p52-tx-gesture.test.js',
  'p53-voice-off.test.js',
  'p54-bill-import.test.js',
  'p55-stats-report.test.js',
  'p56-bill-batch.test.js',
  'p57-mine-fold.test.js',
  'p58-accounts-overview.test.js',
  'p59-record-keypad.test.js',
  'p60-nav-back.test.js',
  'p61-router-history.test.js',
  'p62-home-date-reset.test.js',
  'p63-swipe-nav.test.js',
  'p64-edit-return.test.js',
  'p65-home-swipe-exit.test.js',
  'p66-month-switch.test.js',
  'p67-month-wheel.test.js',
  'p68-record-defaults.test.js'
];

let failed = 0;
for (const t of tests) {
  process.stdout.write('\n========== ' + t + ' ==========\n');
  try {
    const out = execFileSync(process.execPath, [path.join(__dirname, t)], { encoding: 'utf8', cwd: path.join(__dirname, '..') });
    process.stdout.write(out);
  } catch (e) {
    failed++;
    process.stdout.write((e.stdout || '') + (e.stderr || ''));
  }
}
console.log('\n========================================');
console.log(failed === 0 ? '全部测试通过 (' + tests.length + '/' + tests.length + ')' : failed + ' 个测试套件失败');
process.exit(failed ? 1 : 0);
