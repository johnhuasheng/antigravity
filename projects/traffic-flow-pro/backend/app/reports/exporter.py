"""多格式真实仿真实验报告导出器 (PDF / Word .docx / Excel .xlsx / CSV / JSON)。

所有导出数据均严格取自真实运行的仿真引擎轨迹、时间序列记录与多算法同种子对比实验结果。
PDF 导出内置 ReportLab STSong-Light 中文 CID 字体注册，确保简体中文清晰无乱码。
"""

from __future__ import annotations

import csv
from datetime import datetime
import io
import json
from typing import Any

from docx import Document
from openpyxl import Workbook
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def _ensure_pdf_chinese_font() -> str:
    font_name = "STSong-Light"
    try:
        pdfmetrics.getFont(font_name)
    except KeyError:
        pdfmetrics.registerFont(UnicodeCIDFont(font_name))
    return font_name


def generate_auto_analysis_zh(summary: dict[str, Any], comparisons: list[dict[str, Any]]) -> str:
    """基于真实实验统计数据自动撰写专业交通工程诊断结论。"""
    tci = summary.get("congestion_index", 1.0)
    wait = summary.get("avg_wait_sec", 0.0)
    spd = summary.get("avg_speed_kmh", 0.0)
    trips = summary.get("completed_trips", 0)

    state_desc = "整体处于畅通运行区间" if tci < 3.5 else ("处于轻中度可控拥堵状态" if tci < 6.5 else "出现局部高饱和排队与回溢压力")
    lines = [
        f"1. 本次仿真累计运行 {summary.get('sim_time', 0):.1f} 秒，完成完整出行 {trips} 辆次，全网平均车速 {spd:.2f} km/h，平均等待延误 {wait:.2f} 秒，综合交通拥堵指数 TCI 为 {tci:.2f}（{state_desc}）。",
        f"2. 能源与排放评估：基于微观单车加减速与怠速积分，累计燃油消耗 {summary.get('fuel_liters', 0):.3f} L，估算二氧化碳排放 {summary.get('co2_kg', 0):.3f} kg。",
    ]
    if comparisons:
        best = min(comparisons, key=lambda x: x.get("avg_wait_sec", 1e9))
        worst = max(comparisons, key=lambda x: x.get("avg_wait_sec", 0.0))
        impr = 0.0
        if worst.get("avg_wait_sec", 0.0) > 0.1:
            impr = (worst["avg_wait_sec"] - best["avg_wait_sec"]) / worst["avg_wait_sec"] * 100.0
        lines.append(
            f"3. 多算法同随机种子公平对比结论：表现最优的控制策略为【{best.get('algorithm_zh', best.get('algorithm'))}】（平均等待 {best.get('avg_wait_sec'):.2f}s，完成行程 {best.get('completed_trips')} 辆），相较最高延误策略降低等待时间约 {impr:.1f}%。"
        )
    return "\n".join(lines)


def export_csv_bytes(history: list[dict[str, Any]]) -> bytes:
    buf = io.StringIO()
    fields = [
        "sim_time",
        "clock",
        "active_vehicles",
        "backlog_vehicles",
        "completed_trips",
        "throughput_vph",
        "avg_speed_kmh",
        "avg_wait_sec",
        "avg_travel_sec",
        "queue_length",
        "congestion_index",
        "saturation_pct",
        "total_stops",
        "cumulative_delay_sec",
        "fuel_liters",
        "co2_kg",
    ]
    writer = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for row in history:
        writer.writerow(row)
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def export_excel_bytes(
    context: dict[str, Any],
    summary: dict[str, Any],
    history: list[dict[str, Any]],
    comparisons: list[dict[str, Any]],
) -> bytes:
    wb = Workbook()
    ws_sum = wb.active
    ws_sum.title = "实验总览"
    ws_sum.append(["TrafficFlow Pro 智慧城市交通仿真实验报告"])
    ws_sum.append(["导出时间", datetime.now().strftime("%Y-%m-%d %H:%M:%S")])
    ws_sum.append(["地图路网", context.get("map_name", "")])
    ws_sum.append(["仿真内核 / 跟驰模型", f"{context.get('engine', 'micro')} / {context.get('car_following', 'IDM')}"])
    ws_sum.append(["控制算法", context.get("algorithm_zh", context.get("algorithm", ""))])
    ws_sum.append(["随机种子", context.get("seed", 42)])
    ws_sum.append(["天气 / 城市时刻", f"{context.get('weather', 'sunny')} / {summary.get('clock', '')}"])
    ws_sum.append([])
    ws_sum.append(["核心指标", "数值", "单位"])
    metric_rows = [
        ("仿真持续时长", summary.get("sim_time", 0), "秒 (s)"),
        ("当前在途车辆", summary.get("active_vehicles", 0), "辆"),
        ("累计完成行程", summary.get("completed_trips", 0), "辆"),
        ("等效小时通行量", summary.get("throughput_vph", 0), "veh/h"),
        ("全网平均车速", summary.get("avg_speed_kmh", 0), "km/h"),
        ("平均等待时间", summary.get("avg_wait_sec", 0), "秒 (s)"),
        ("平均旅行时间", summary.get("avg_travel_sec", 0), "秒 (s)"),
        ("当前排队车辆数", summary.get("queue_length", 0), "辆"),
        ("综合拥堵指数 (TCI)", summary.get("congestion_index", 1.0), "1~10"),
        ("累计停车次数", summary.get("total_stops", 0), "次"),
        ("累计延误时间", summary.get("cumulative_delay_sec", 0), "车·秒"),
        ("累计燃油消耗", summary.get("fuel_liters", 0), "升 (L)"),
        ("估算碳排放 (CO2)", summary.get("co2_kg", 0), "千克 (kg)"),
    ]
    for r in metric_rows:
        ws_sum.append(list(r))

    ws_ts = wb.create_sheet("时间序列原始数据")
    headers = [
        "仿真时刻(s)", "城市时钟", "在途车辆", "完成行程", "平均车速(km/h)",
        "平均等待(s)", "排队数", "拥堵指数", "饱和度(%)", "累计油耗(L)", "累计碳排(kg)",
    ]
    ws_ts.append(headers)
    for h in history:
        ws_ts.append([
            h.get("sim_time", 0), h.get("clock", ""), h.get("active_vehicles", 0),
            h.get("completed_trips", 0), h.get("avg_speed_kmh", 0), h.get("avg_wait_sec", 0),
            h.get("queue_length", 0), h.get("congestion_index", 0), h.get("saturation_pct", 0),
            h.get("fuel_liters", 0), h.get("co2_kg", 0),
        ])

    if comparisons:
        ws_cmp = wb.create_sheet("多算法对比实验")
        ws_cmp.append(["算法名称", "随机种子", "仿真时长(s)", "完成行程(辆)", "平均车速(km/h)", "平均等待(s)", "拥堵指数", "累计油耗(L)", "碳排放(kg)"])
        for c in comparisons:
            ws_cmp.append([
                c.get("algorithm_zh", c.get("algorithm", "")),
                c.get("seed", 42),
                c.get("duration_sec", 0),
                c.get("completed_trips", 0),
                c.get("avg_speed_kmh", 0),
                c.get("avg_wait_sec", 0),
                c.get("congestion_index", 0),
                c.get("fuel_liters", 0),
                c.get("co2_kg", 0),
            ])

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def export_word_bytes(
    context: dict[str, Any],
    summary: dict[str, Any],
    comparisons: list[dict[str, Any]],
) -> bytes:
    doc = Document()
    doc.add_heading("TrafficFlow Pro 智慧城市交通仿真与控制实验报告", level=0)
    doc.add_paragraph(f"生成时间：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")

    doc.add_heading("一、实验目的与仿真环境", level=1)
    doc.add_paragraph(
        "本实验旨在通过微观车辆跟驰、换道与交叉口相位状态机仿真，定量评估城市道路网络在特定潮汐交通需求、天气条件与信号控制算法下的通行效率、排队延误与碳排放表现。"
    )
    env_items = [
        f"道路网络：{context.get('map_name')}（节点数：{context.get('node_count')}，有向路段数：{context.get('edge_count')}）",
        f"仿真引擎：{context.get('engine')} | 跟驰模型：{context.get('car_following')} | 路径规划：{context.get('routing_algo')}",
        f"当前信号控制算法：{context.get('algorithm_zh')} | 固定随机种子：{context.get('seed')}",
        f"气象与时段：{context.get('weather')} | 城市时间：{summary.get('clock')} | 需求倍率：{context.get('demand_scale')}x",
    ]
    for it in env_items:
        doc.add_paragraph(it, style="List Bullet")

    doc.add_heading("二、核心交通工程运行指标", level=1)
    tbl = doc.add_table(rows=1, cols=3)
    hdr = tbl.rows[0].cells
    hdr[0].text = "统计指标"
    hdr[1].text = "实测值"
    hdr[2].text = "单位"
    for name, val, unit in [
        ("累计仿真时间", f"{summary.get('sim_time', 0):.1f}", "s"),
        ("在途活跃车辆 / 待入网积压", f"{summary.get('active_vehicles', 0)} / {summary.get('backlog_vehicles', 0)}", "辆"),
        ("已完成完整行程车辆", str(summary.get("completed_trips", 0)), "辆"),
        ("全城平均行驶车速", f"{summary.get('avg_speed_kmh', 0):.2f}", "km/h"),
        ("平均路口等待时间", f"{summary.get('avg_wait_sec', 0):.2f}", "s"),
        ("平均单程旅行时间", f"{summary.get('avg_travel_sec', 0):.2f}", "s"),
        ("全网排队车辆总数", str(summary.get("queue_length", 0)), "辆"),
        ("综合拥堵指数 (TCI)", f"{summary.get('congestion_index', 1.0):.2f}", "1.0~10.0"),
        ("估算累计油耗 / CO2 排放", f"{summary.get('fuel_liters', 0):.3f} L / {summary.get('co2_kg', 0):.3f} kg", "L / kg"),
    ]:
        row_cells = tbl.add_row().cells
        row_cells[0].text = name
        row_cells[1].text = val
        row_cells[2].text = unit

    if comparisons:
        doc.add_heading("三、多信号控制算法同随机种子性能对比", level=1)
        ctbl = doc.add_table(rows=1, cols=6)
        ch = ctbl.rows[0].cells
        for idx, title in enumerate(["控制算法", "完成车辆", "平均车速(km/h)", "平均等待(s)", "拥堵指数", "CO2(kg)"]):
            ch[idx].text = title
        for c in comparisons:
            rc = ctbl.add_row().cells
            rc[0].text = str(c.get("algorithm_zh", c.get("algorithm", "")))
            rc[1].text = str(c.get("completed_trips", 0))
            rc[2].text = f"{c.get('avg_speed_kmh', 0):.2f}"
            rc[3].text = f"{c.get('avg_wait_sec', 0):.2f}"
            rc[4].text = f"{c.get('congestion_index', 0):.2f}"
            rc[5].text = f"{c.get('co2_kg', 0):.3f}"

    doc.add_heading("四、实验结果自动诊断分析", level=1)
    doc.add_paragraph(generate_auto_analysis_zh(summary, comparisons))

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def export_pdf_bytes(
    context: dict[str, Any],
    summary: dict[str, Any],
    comparisons: list[dict[str, Any]],
) -> bytes:
    cjk_font = _ensure_pdf_chinese_font()
    buf = io.BytesIO()
    pdf = SimpleDocTemplate(buf, pagesize=A4, leftMargin=38, rightMargin=38, topMargin=40, bottomMargin=40)
    styles = getSampleStyleSheet()

    title_style = ParagraphStyle(
        "ZhTitle", parent=styles["Title"], fontName=cjk_font, fontSize=17, leading=24, textColor=colors.HexColor("#0f172a")
    )
    h1_style = ParagraphStyle(
        "ZhH1", parent=styles["Heading2"], fontName=cjk_font, fontSize=12.5, leading=18, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#1d4ed8")
    )
    body_style = ParagraphStyle(
        "ZhBody", parent=styles["Normal"], fontName=cjk_font, fontSize=9.8, leading=15, textColor=colors.HexColor("#1e293b")
    )

    story: list[Any] = [
        Paragraph("TrafficFlow Pro 智慧城市交通仿真实验报告", title_style),
        Paragraph(f"生成日期：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')} | 随机种子：{context.get('seed')}", body_style),
        Spacer(1, 10),
        Paragraph("一、实验配置与道路网络概况", h1_style),
        Paragraph(
            f"路网名称：{context.get('map_name')}（节点 {context.get('node_count')} 个，有向路段 {context.get('edge_count')} 条）<br/>"
            f"仿真内核：{context.get('engine')} | 跟驰模型：{context.get('car_following')} | 寻路算法：{context.get('routing_algo')}<br/>"
            f"信号控制策略：{context.get('algorithm_zh')} | 气象条件：{context.get('weather')} | 城市时刻：{summary.get('clock')}",
            body_style,
        ),
        Paragraph("二、实测交通流运行指标汇总", h1_style),
    ]

    table_data = [
        ["指标名称", "实测数值", "单位", "指标名称", "实测数值", "单位"],
        ["仿真运行时间", f"{summary.get('sim_time', 0):.1f}", "s", "已完成行程", str(summary.get("completed_trips", 0)), "辆"],
        ["当前在途车辆", str(summary.get("active_vehicles", 0)), "辆", "等效小时流量", f"{summary.get('throughput_vph', 0):.1f}", "veh/h"],
        ["全城平均车速", f"{summary.get('avg_speed_kmh', 0):.2f}", "km/h", "平均等待时间", f"{summary.get('avg_wait_sec', 0):.2f}", "s"],
        ["当前排队长度", str(summary.get("queue_length", 0)), "辆", "综合拥堵指数", f"{summary.get('congestion_index', 1.0):.2f}", "1~10"],
        ["累计燃油消耗", f"{summary.get('fuel_liters', 0):.3f}", "L", "估算碳排放", f"{summary.get('co2_kg', 0):.3f}", "kg"],
    ]
    t = Table(table_data, colWidths=[92, 62, 34, 92, 62, 34])
    t.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), cjk_font),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("ALIGN", (1, 1), (-1, -1), "CENTER"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
            ]
        )
    )
    story.append(t)

    if comparisons:
        story.append(Paragraph("三、多信号控制算法同种子对比实验", h1_style))
        cmp_rows = [["控制算法", "完成行程(辆)", "平均车速(km/h)", "平均等待(s)", "拥堵指数", "CO2(kg)"]]
        for c in comparisons:
            cmp_rows.append([
                str(c.get("algorithm_zh", c.get("algorithm", ""))),
                str(c.get("completed_trips", 0)),
                f"{c.get('avg_speed_kmh', 0):.2f}",
                f"{c.get('avg_wait_sec', 0):.2f}",
                f"{c.get('congestion_index', 0):.2f}",
                f"{c.get('co2_kg', 0):.3f}",
            ])
        ct = Table(cmp_rows, colWidths=[126, 62, 68, 62, 56, 56])
        ct.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, -1), cjk_font),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.8),
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f766e")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                    ("ALIGN", (1, 1), (-1, -1), "CENTER"),
                ]
            )
        )
        story.append(ct)

    story.append(Paragraph("四、实验结论与工程诊断", h1_style))
    analysis_html = generate_auto_analysis_zh(summary, comparisons).replace("\n", "<br/>")
    story.append(Paragraph(analysis_html, body_style))

    pdf.build(story)
    return buf.getvalue()


def export_project_json_bytes(project_bundle: dict[str, Any]) -> bytes:
    return json.dumps(project_bundle, ensure_ascii=False, indent=2).encode("utf-8")
