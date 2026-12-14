# Mermaid · 阅读样例

## 图 1　旅途中的三条路线

```mermaid
flowchart TD
  A["harbor.atlas.example.org<br/>海港"] -->|乘船| B["湖心岛"]
  C["north-station.atlas.example.org<br/>北站"] --> D["湖畔码头"]
  D --> E["观景台"]
  F["east.atlas.example.org<br/>东门"] --> G["古镇"]
  classDef ferry fill:#fff4e5,stroke:#daa066,color:#76451c
  classDef lake fill:#eaf1ff,stroke:#7599d8,color:#244d89
  classDef forest fill:#e3f6ef,stroke:#6eb5a0,color:#175e4d
  class B,G ferry
  class D lake
  class E forest
```

## 图 2　行程确认

```mermaid
sequenceDiagram
  participant A as 旅客
  participant B as 车站
  A->>B: 查询班次
  B-->>A: 返回时间表
```

## 图 3　宽图与分支

```mermaid
flowchart LR
  S[出发] --> A[第一站 汉江路] --> B[第二站 湖心岛] --> C{是否换乘}
  C -->|是| D[第三站 海岸线] --> F[终点站 灯塔]
  C -->|否| E[第三站 云杉林] --> F
```

## 公式与插图

行内公式 $E=mc^2$ 和独立公式。

$$
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$

![旅行印记](travel.svg)
