# 持仓收益功能设计预览

更新时间：2026-08-06

本目录保存持仓收益功能的初步讨论效果图，仅用于产品方案评审，不代表功能已经实现。

关联开发计划：
[`../../plans/evm-swap-holdings-profit-module-plan.md`](../../plans/evm-swap-holdings-profit-module-plan.md)。

## Swap 内嵌模块（当前推荐）

持仓与“Musk节目单”共用 Swap 页面左侧辅助区域，用户点击“买入”或“卖出”后，可直接在右侧继续完成兑换。

![Swap 内嵌持仓模块](swap-embedded-holdings-module.png)

图片只用于布局参考。实施以开发计划为准：增加省略且可复制的合约地址、持仓余额和
持仓成本；不显示“查看完整分析”和“收起”按钮。

## 独立持仓页面（备选）

适合作为后续完整分析页的参考，可承载收益曲线、成本明细、已实现收益和导出等重度功能。

![独立持仓页面](standalone-holdings-page.png)
