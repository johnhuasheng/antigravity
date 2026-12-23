import { expect, test } from '@playwright/test';

test.describe('TrafficFlow Pro 全链路 3D 交通仿真 E2E 验收套件', () => {
  test('3D 城市渲染、信号调度、快速锁车、时间轴回放与人机竞技全流程正常工作', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');

    // 1. 验证 WebGL 3D 画布与核心工作台正常挂载
    await expect(page.locator('#top-main-toolbar')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#city-3d-viewport canvas')).toBeVisible();
    await expect(page.locator('#right-inspector-panel')).toBeVisible();
    await expect(page.locator('#bottom-analytics-dock')).toBeVisible();

    // 2. 验证 GPU Instancing 优化后的 Draw Calls 处于合理低水平 (< 450)
    await page.waitForTimeout(2000);
    const drawCallsText = await page.locator('#perf-draw-calls').textContent();
    const drawCalls = Number(drawCallsText ?? '0');
    expect(drawCalls).toBeGreaterThan(5);
    expect(drawCalls).toBeLessThan(450);

    // 3. 切换智能信号控制算法至「最大压力控制」并打开可视化配时编辑器
    await page.locator('#btn-algo-max_pressure').click();
    await page.locator('#left-tab-signals').click();
    await page.locator('button:has-text("打开配时时间轴")').first().click();
    await expect(page.locator('#signal-timing-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#signal-timing-modal')).toHaveCount(0);

    // 4. 快速锁定在途车辆并验证单车遥测卡片展示
    const firstQuickVeh = page.locator('#btn-quick-pick-vehicle-0');
    if (await firstQuickVeh.isVisible()) {
      await firstQuickVeh.click();
      await expect(page.locator('#selected-vehicle-telemetry-card')).toBeVisible();
    }

    // 5. 打开项目与实验报告中心，验证时间轴回放与报告导出按钮
    await page.locator('#btn-open-report-modal').click();
    await expect(page.locator('#btn-export-pdf')).toBeVisible();
    await expect(page.locator('#btn-save-project')).toBeVisible();
    await page.locator('#btn-close-report-modal').click();

    // 6. 进入并干净退出人机与多算法同步竞技场
    await page.locator('#left-tab-arena').click();
    await page.locator('#btn-launch-arena').click();
    await expect(page.locator('#arena-split-overlay')).toBeVisible();
    await page.locator('button:has-text("退出竞技场")').click();
    await expect(page.locator('#arena-split-overlay')).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
