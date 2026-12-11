const assert = require('assert');
const { launchPersistent, makeProfile, fileUrl } = require('./helpers/browser');

(async () => {
  const profile = makeProfile('p55');
  let ctx = await launchPersistent(profile);
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(fileUrl('index.html'));
    await page.waitForFunction(() => window.__APP_READY__ === true);

    // 固定 2026 年 11 月的数据：11 月已过完，日均支出按 30 天算
    const main = await page.evaluate(async () => {
      await App.db.clearAll();
      App.store.resetForTest();
      await App.store.load();

      const s = App.store.getState();
      const ledger = s.ledgers[0], acc = s.accounts[0];
      const cat = (kind, name) => s.categories.find(c => c.kind === kind && c.name === name && !c.parentId);
      const sub = (parentName, name) => {
        const p = cat('expense', parentName) || s.categories.find(c => c.name === parentName && !c.parentId);
        return s.categories.find(c => c.name === name && c.parentId === p.id);
      };

      const rows = [
        ['expense', '购物', '服饰', 30000, '2026-11-02', '10:00'],
        ['expense', '购物', '服饰', 30332, '2026-11-15', '20:30'],
        ['expense', '购物', '日用品', 45452, '2026-11-03', '09:12'],
        ['expense', '餐饮', '午餐', 57424, '2026-11-04', '12:20'],
        ['expense', '餐饮', '晚餐', 27983, '2026-11-20', '18:40'],
        ['expense', '交通', '打车', 50000, '2026-11-05', '08:05'],
        ['income', '工资', '月薪', 2451662, '2026-11-01', '09:00'],
        ['income', '红包', '收红包', 20000, '2026-11-28', '21:10']
      ];

      const txs = rows.map((r, i) => {
        const kind = r[0];
        const parent = s.categories.find(c => c.kind === kind && c.name === r[1] && !c.parentId);
        const child = s.categories.find(c => c.name === r[2] && c.parentId === parent.id);
        return {
          id: 'p55-' + i, ledgerId: ledger.id, type: kind, amount: r[3],
          accountId: acc.id, categoryId: parent.id, subCategoryId: child.id,
          date: r[4], time: r[5], note: '', createdAt: Date.now(), updatedAt: Date.now()
        };
      });

      await App.db.bulkPut({ transactions: txs });
      await App.store.load();

      App.pages.stats.setRange({ mode: 'month', start: '2026-11-01', end: '2026-11-30' });
      App.router.go('stats');

      const q = sel => document.querySelector(sel);
      return {
        label: q('#st-period').textContent.trim(),
        expense: q('#st-expense').textContent,
        income: q('#st-income').textContent,
        net: q('#st-net').textContent,
        daily: q('#st-daily').textContent,
        metricCount: document.querySelectorAll('.st-metric').length,
        hasPie: !!q('#pie'),
        hasBars: !!q('#bars'),
        entries: Array.from(document.querySelectorAll('.st-entry')).map(x => x.textContent.trim()),
        ranks: Array.from(document.querySelectorAll('#st-ranks .st-rank')).map(x => ({
          name: x.querySelector('.st-rank-line b').textContent,
          amount: x.querySelector('.st-rank-line em').textContent,
          meta: x.querySelector('.st-rank-meta').textContent.replace(/\s+/g, ' ')
        })),
        tappable: document.querySelectorAll('#st-ranks .st-rank.tappable').length,
        legend: q('#pie-legend').textContent.replace(/\s+/g, ' ').trim()
      };
    });

    assert.strictEqual(main.label, '2026年11月', '顶部应显示选中的月份');
    assert.strictEqual(main.metricCount, 4, '应有支出/收入/结余/日均支出四个指标');
    assert.ok(main.expense.includes('2,411.91'), '11 月支出应为 2,411.91，实际 ' + main.expense);
    assert.ok(main.income.includes('24,716.62'), '11 月收入应为 24,716.62，实际 ' + main.income);
    assert.ok(main.net.includes('22,304.71'), '结余应为 22,304.71，实际 ' + main.net);
    assert.ok(main.daily.includes('80.40'), '日均支出应为 2411.91/30=80.40，实际 ' + main.daily);
    assert.strictEqual(main.hasPie, true, '支出分布饼图应存在');
    assert.strictEqual(main.hasBars, true, '趋势图应存在');
    assert.deepStrictEqual(main.entries, ['收支汇总', '分类汇总'], '两个入口应存在');
    assert.deepStrictEqual(main.ranks.map(r => r.name), ['购物', '餐饮', '交通'], '分类应按金额从高到低');
    assert.ok(main.ranks[0].amount.includes('1,057.84'), '购物应为 603.32+454.52=1,057.84');
    assert.ok(main.ranks[0].meta.includes('3 笔'), '购物应有 3 笔');
    assert.ok(main.legend.includes('餐饮') && main.legend.includes('%'), '图例应带分类与占比');
    assert.strictEqual(main.tappable, 3, '分类行都应可点进明细');

    // 前后翻月
    const prev = await page.evaluate(() => {
      document.getElementById('st-prev').click();
      return { label: document.getElementById('st-period').textContent.trim(), expense: document.getElementById('st-expense').textContent };
    });
    assert.strictEqual(prev.label, '2026年10月', '点上一月应切到 10 月');
    assert.ok(prev.expense.includes('0.00'), '10 月没有数据，支出应为 0');

    const next = await page.evaluate(() => {
      document.getElementById('st-next').click();
      return document.getElementById('st-period').textContent.trim();
    });
    assert.strictEqual(next, '2026年11月', '点下一月应回到 11 月');

    // 收支汇总
    const trend = await page.evaluate(() => {
      document.querySelector('[data-sub="trend"]').click();
      return {
        title: document.querySelector('.st-nav-title').textContent,
        hasCanvas: !!document.querySelector('#trend-lines'),
        months: Array.from(document.querySelectorAll('.st-month')).map(x => x.textContent.replace(/\s+/g, ' ').trim())
      };
    });
    assert.strictEqual(trend.title, '收支汇总', '应进入收支汇总页');
    assert.strictEqual(trend.hasCanvas, true, '收支汇总应有趋势图');
    assert.strictEqual(trend.months.length, 1, '列表只列有流水的月份');
    assert.ok(trend.months[0].includes('2026年11月') && trend.months[0].includes('结余'), '月份卡片应含年月与结余');
    assert.ok(trend.months[0].includes('24,716.62'), '11 月卡片应显示当月收入');

    const backToMonth = await page.evaluate(() => {
      document.querySelector('.st-month').click();
      return document.getElementById('st-period').textContent.trim();
    });
    assert.strictEqual(backToMonth, '2026年11月', '点月份卡片应回到该月总览');

    // 分类汇总
    const catsum = await page.evaluate(() => {
      document.querySelector('[data-sub="cats"]').click();
      const cols = Array.from(document.querySelectorAll('.st-col')).map(c => ({
        title: c.querySelector('h4').textContent.trim(),
        cats: Array.from(c.querySelectorAll('.st-col-cat')).map(x => x.textContent.replace(/\s+/g, ' ').trim()),
        subs: Array.from(c.querySelectorAll('.st-col-sub')).map(x => x.textContent.replace(/\s+/g, ' ').trim())
      }));
      return { title: document.querySelector('.st-nav-title').textContent, cols, hasRange: document.querySelector('.st-sub-line').textContent.includes('2026-11-01') };
    });
    assert.strictEqual(catsum.title, '分类汇总', '应进入分类汇总页');
    assert.strictEqual(catsum.cols.length, 2, '应分支出与收入两列');
    assert.ok(catsum.cols[0].cats[0].includes('购物') && catsum.cols[0].cats[0].includes('1,057.84'), '支出列第一行应为购物 1,057.84');
    assert.ok(catsum.cols[0].subs.some(s => s.includes('午餐') && s.includes('574.24')), '支出列应展开小类午餐 574.24');
    assert.ok(catsum.cols[1].cats.some(s => s.includes('工资')), '收入列应有工资');
    assert.strictEqual(catsum.hasRange, true, '应显示统计区间');

    // 分类明细：分类流水
    const detail = await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('.st-col-cat')).find(x => x.textContent.includes('购物'));
      row.click();
      return {
        title: document.querySelector('.st-nav-title').textContent,
        tabs: Array.from(document.querySelectorAll('.st-tabs [data-tab]')).map(x => x.textContent),
        days: Array.from(document.querySelectorAll('.st-day-head')).map(x => x.textContent.replace(/\s+/g, ' ').trim()),
        txs: Array.from(document.querySelectorAll('.st-tx')).map(x => x.textContent.replace(/\s+/g, ' ').trim()),
        hasChart: !!document.querySelector('#cat-chart'),
        hasGran: document.querySelectorAll('[data-seg="gran"] [data-val]').length
      };
    });
    assert.strictEqual(detail.title, '购物', '应进入购物分类明细');
    assert.deepStrictEqual(detail.tabs, ['分类流水', '标签汇总'], '应有两个页签');
    assert.strictEqual(detail.hasChart, true, '分类明细应有趋势图');
    assert.strictEqual(detail.hasGran, 5, '应有日周月季年五种粒度');
    assert.strictEqual(detail.days.length, 3, '购物发生在 3 天，应分 3 组');
    assert.strictEqual(detail.txs.length, 3, '购物共 3 笔');
    assert.ok(detail.txs.some(t => t.includes('[服饰]') && t.includes('300.00')), '流水应带小类与金额');

    // 分类明细：标签汇总
    const tags = await page.evaluate(() => {
      document.querySelector('.st-tabs [data-tab="tag"]').click();
      return {
        hasPie: !!document.querySelector('#cat-tag-pie'),
        rows: Array.from(document.querySelectorAll('.st-rank')).map(x => ({
          name: x.querySelector('.st-rank-line b').textContent,
          amount: x.querySelector('.st-rank-line em').textContent,
          meta: x.querySelector('.st-rank-meta').textContent.replace(/\s+/g, ' ')
        }))
      };
    });
    assert.strictEqual(tags.hasPie, true, '标签汇总应有饼图');
    assert.deepStrictEqual(tags.rows.map(r => r.name), ['服饰', '日用品'], '标签应按金额排序');
    assert.ok(tags.rows[0].amount.includes('603.32'), '服饰应为 603.32');
    assert.ok(tags.rows[0].meta.includes('2 笔'), '服饰应显示笔数');

    // 返回：先回分类汇总，再回总览
    const back = await page.evaluate(() => {
      document.getElementById('st-back').click();
      const t1 = document.querySelector('.st-nav-title').textContent;
      document.getElementById('st-back').click();
      return { t1, t2: document.querySelector('#st-period') ? document.getElementById('st-period').textContent.trim() : '' };
    });
    assert.strictEqual(back.t1, '分类汇总', '分类明细返回应回到分类汇总');
    assert.strictEqual(back.t2, '2026年11月', '再返回应回到月度总览');

    // 总览切「标签」：按小类汇总，且不再可点进分类
    const tagMode = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('[data-seg="listMode"] [data-val]')).find(b => b.dataset.val === 'tag');
      btn.click();
      return {
        names: Array.from(document.querySelectorAll('#st-ranks .st-rank .st-rank-line b')).map(x => x.textContent),
        tappable: document.querySelectorAll('#st-ranks .st-rank.tappable').length,
        hint: (document.querySelector('#st-ranks .st-rank-hint') || {}).textContent || ''
      };
    });
    assert.deepStrictEqual(tagMode.names, ['服饰', '午餐', '打车', '日用品', '晚餐'], '标签应按金额排序');
    assert.strictEqual(tagMode.tappable, 0, '标签行不进入分类明细');
    assert.ok(tagMode.hint.includes('购物'), '标签应标注来自哪个大类');

    // 切到收入分布
    const incomeMode = await page.evaluate(() => {
      // 先切回「分类」，再看收入分布
      Array.from(document.querySelectorAll('[data-seg="listMode"] [data-val]')).find(b => b.dataset.val === 'cat').click();
      const btn = Array.from(document.querySelectorAll('[data-seg="distMode"] [data-val]')).find(b => b.dataset.val === 'income');
      btn.click();
      return {
        title: Array.from(document.querySelectorAll('.st-card-head h3')).map(x => x.textContent),
        names: Array.from(document.querySelectorAll('#st-ranks .st-rank .st-rank-line b')).map(x => x.textContent),
        expense: document.getElementById('st-expense').textContent
      };
    });
    assert.ok(incomeMode.title.includes('收入分布'), '应切到收入分布');
    assert.deepStrictEqual(incomeMode.names, ['工资', '红包'], '收入排行应为工资/红包');
    assert.ok(incomeMode.expense.includes('2,411.91'), '切分布不应改变支出指标');

    assert.deepStrictEqual(errors, [], '不应有异常: ' + errors.join(','));

    await ctx.close();
    console.log('P55 统计报表测试通过');
    process.exit(0);
  } catch (e) {
    try { await ctx.close(); } catch (_) { }
    console.error('P55 测试失败:', e.stack || e.message);
    process.exit(1);
  }
})();
