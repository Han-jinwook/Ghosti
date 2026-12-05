# -*- coding: utf-8 -*-
"""
❖ [창 UI ②] 👻 귀신검색창 WebView2 프리미엄 프론트엔드 번들 (ghost_search_wv2_ui_html.py)
- 외부 네트워크/CDN 의존성 0% (오프라인 PC에서도 0.005초 즉시 렌더링)
- 웹 쇼룸 & 모던 탐색기 감성(Crisp Frosted Pearl + Signature Teal-Mint #0D9488) 100% 반영
- 핵심 UX:
  1) 1줄 슬림 대기 바(Ctrl+0 첫 호출) ↔ 중형 스플릿 라이브 프리뷰(960×640) ↔ 대형 비주얼 갤러리 그리드(1360×860)
  2) 8방향(상·하·좌·우 + 4모서리) 리사이즈 히트존 & 상단 헤더 무지연 드래그 이동
  3) 프로스티드 글래스 커스텀 우클릭 컨텍스트 메뉴 (파일 종류별 맞춤 액션 + 1줄 슬림 바 자동 높이 확장/복원)
  4) 방향키(↑↓←→) · Enter · Esc · 최근 검색어 알약 칩 · 검색어 형광펜 하이라이트 · 인물 인식키 배지 · 원격 기기 배지
  5) 사진 라이트박스 확대 모달 & 동영상 화면 글자(WinRT OCR) 통째 추출·커서 즉시 주입 모달
"""

from __future__ import annotations

GHOST_SEARCH_WV2_HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>👻 귀신검색창</title>
<style>
  :root {
    --bg-app: #F8FAFC;
    --bg-surface: #FFFFFF;
    --bg-subtle: #F1F5F9;
    --bg-mint-soft: #F0FDFA;
    --bg-mint-hover: #CCFBF1;
    --teal-500: #14B8A6;
    --teal-600: #0D9488;
    --teal-700: #0F766E;
    --teal-800: #115E59;
    --slate-900: #0F172A;
    --slate-800: #1E293B;
    --slate-700: #334155;
    --slate-600: #475569;
    --slate-500: #64748B;
    --slate-400: #94A3B8;
    --slate-300: #CBD5E1;
    --slate-200: #E2E8F0;
    --amber-bg: #FEF3C7;
    --amber-mark: #FDE68A;
    --radius-lg: 14px;
    --radius-md: 11px;
    --radius-sm: 8px;
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    user-select: none;
    -webkit-user-select: none;
  }

  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    font-family: 'Pretendard Variable', 'Pretendard', 'Malgun Gothic', 'Apple SD Gothic Neo', 'Segoe UI', sans-serif;
    background: var(--bg-surface);
    color: var(--slate-900);
    -webkit-font-smoothing: antialiased;
  }

  /* 바깥 크리스탈 프레임 테두리 */
  .app-shell {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%);
    border: 1.5px solid rgba(13, 148, 136, 0.34);
    border-radius: 12px;
    overflow: hidden;
  }

  /* 8방향 무진동 창 크기 조절 투명 히트존 */
  .rz-zone {
    position: fixed;
    z-index: 9000;
  }
  .rz-n  { top: 0; left: 14px; right: 14px; height: 6px; cursor: ns-resize; }
  .rz-s  { bottom: 0; left: 14px; right: 14px; height: 7px; cursor: ns-resize; }
  .rz-w  { left: 0; top: 14px; bottom: 14px; width: 6px; cursor: ew-resize; }
  .rz-e  { right: 0; top: 14px; bottom: 14px; width: 7px; cursor: ew-resize; }
  .rz-nw { top: 0; left: 0; width: 14px; height: 14px; cursor: nwse-resize; z-index: 9001; }
  .rz-se { bottom: 0; right: 0; width: 16px; height: 16px; cursor: nwse-resize; z-index: 9001; }
  .rz-ne { top: 0; right: 0; width: 14px; height: 14px; cursor: nesw-resize; z-index: 9001; }
  .rz-sw { bottom: 0; left: 0; width: 14px; height: 14px; cursor: nesw-resize; z-index: 9001; }

  body.is-idle-bar .rz-zone {
    display: none;
  }

  /* 우하단 은은한 리사이즈 그립 도트 */
  .se-grip-indicator {
    position: fixed;
    right: 4px;
    bottom: 4px;
    width: 10px;
    height: 10px;
    pointer-events: none;
    z-index: 8999;
    opacity: 0.42;
    background:
      linear-gradient(135deg, transparent 50%, #0D9488 50%, #0D9488 62%, transparent 62%, transparent 76%, #0D9488 76%, #0D9488 88%, transparent 88%);
  }
  body.is-idle-bar .se-grip-indicator {
    display: none;
  }

  /* 1단 상단 프리미엄 검색 헤더 */
  .top-header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px 9px 12px;
    background: rgba(255, 255, 255, 0.96);
    border-bottom: 1px solid rgba(226, 232, 240, 0.85);
    flex-shrink: 0;
  }
  body.is-idle-bar .top-header {
    border-bottom-color: transparent;
    padding: 10px 12px 8px 12px;
  }

  .brand-drag-handle {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    cursor: move;
    padding: 3px 6px 3px 2px;
    border-radius: 10px;
    flex-shrink: 0;
    transition: background 0.15s ease;
  }
  .brand-drag-handle:hover {
    background: var(--bg-subtle);
  }

  .ghost-mascot-wrap {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    background: linear-gradient(135deg, #CCFBF1 0%, #99F6E4 100%);
    border: 1px solid rgba(20, 184, 166, 0.35);
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 2px 6px rgba(13, 148, 136, 0.15);
    animation: ghostFloat 2.8s ease-in-out infinite;
    overflow: hidden;
  }
  .ghost-mascot-wrap img {
    width: 24px;
    height: 24px;
    object-fit: contain;
    pointer-events: none;
  }
  @keyframes ghostFloat {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-2px); }
  }

  .brand-badge {
    font-size: 13px;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: var(--slate-900);
    display: flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .brand-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--teal-500);
    box-shadow: 0 0 0 3px rgba(20, 184, 166, 0.18);
  }

  /* 크리스탈 캡슐 검색 입력창 */
  .search-capsule {
    flex: 1;
    min-width: 0;
    height: 40px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 6px 0 12px;
    background: #FFFFFF;
    border: 1.5px solid #CBD5E1;
    border-radius: 12px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), inset 0 1px 1px rgba(241, 245, 249, 0.6);
    transition: border-color 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
  }
  .search-capsule:focus-within {
    border-color: var(--teal-500);
    box-shadow: 0 0 0 3.5px rgba(20, 184, 166, 0.15), 0 3px 10px rgba(13, 148, 136, 0.08);
  }

  .search-loupe {
    width: 16px;
    height: 16px;
    color: var(--teal-600);
    flex-shrink: 0;
  }

  #searchInput {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: none;
    outline: none;
    background: transparent;
    font-family: inherit;
    font-size: 14px;
    font-weight: 600;
    color: var(--slate-900);
    letter-spacing: -0.015em;
    user-select: text;
    -webkit-user-select: text;
  }
  #searchInput::placeholder {
    color: var(--slate-400);
    font-weight: 500;
  }

  .clear-btn {
    width: 22px;
    height: 22px;
    border-radius: 999px;
    border: none;
    background: var(--bg-subtle);
    color: var(--slate-500);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    display: none;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: all 0.12s ease;
  }
  .clear-btn.visible {
    display: inline-flex;
  }
  .clear-btn:hover {
    background: var(--slate-200);
    color: var(--slate-800);
  }

  .search-go-btn {
    height: 30px;
    padding: 0 12px;
    border-radius: 9px;
    border: none;
    background: linear-gradient(135deg, #14B8A6 0%, #0D9488 100%);
    color: #FFFFFF;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 800;
    letter-spacing: -0.02em;
    cursor: pointer;
    flex-shrink: 0;
    box-shadow: 0 1px 3px rgba(13, 148, 136, 0.28);
    transition: transform 0.12s ease, filter 0.12s ease;
  }
  .search-go-btn:hover {
    filter: brightness(1.05);
    transform: translateY(-0.5px);
  }
  .search-go-btn:active {
    transform: translateY(0) scale(0.98);
  }

  /* 우측 창 모드 전환 & 닫기 버튼 */
  .win-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .mode-toggle-btn {
    height: 32px;
    padding: 0 10px;
    border-radius: 9px;
    border: 1px solid var(--slate-200);
    background: var(--bg-subtle);
    color: var(--slate-700);
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: -0.02em;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    transition: all 0.14s ease;
  }
  .mode-toggle-btn:hover {
    background: var(--bg-mint-soft);
    border-color: rgba(20, 184, 166, 0.45);
    color: var(--teal-700);
  }
  .mode-toggle-btn.is-large {
    background: var(--bg-mint-soft);
    border-color: rgba(13, 148, 136, 0.4);
    color: var(--teal-700);
  }

  .win-close-btn {
    width: 32px;
    height: 32px;
    border-radius: 9px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--slate-500);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: all 0.14s ease;
  }
  .win-close-btn:hover {
    background: #FEE2E2;
    color: #DC2626;
  }

  /* 최근 검색어 슬림 알약 바 */
  .recent-bar {
    display: none;
    align-items: center;
    gap: 6px;
    padding: 2px 14px 8px 14px;
    background: rgba(255, 255, 255, 0.94);
    border-bottom: 1px solid rgba(226, 232, 240, 0.7);
    overflow-x: auto;
    flex-shrink: 0;
  }
  .recent-bar::-webkit-scrollbar { display: none; }
  .recent-bar.visible {
    display: flex;
  }
  body.is-idle-bar .recent-bar {
    border-bottom: none;
    padding-top: 0px;
    padding-bottom: 9px;
  }

  .recent-label {
    font-size: 11px;
    font-weight: 700;
    color: var(--slate-400);
    white-space: nowrap;
    margin-right: 2px;
  }

  .recent-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 8px 0 9px;
    border-radius: 999px;
    background: var(--bg-subtle);
    border: 1px solid var(--slate-200);
    color: var(--slate-700);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.13s ease;
  }
  .recent-chip:hover {
    background: var(--bg-mint-soft);
    border-color: rgba(20, 184, 166, 0.45);
    color: var(--teal-700);
  }
  .recent-chip-del {
    width: 14px;
    height: 14px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 10px;
    color: var(--slate-400);
  }
  .recent-chip-del:hover {
    background: rgba(15, 23, 42, 0.1);
    color: var(--slate-800);
  }

  .recent-clear-all {
    margin-left: auto;
    font-size: 11px;
    font-weight: 600;
    color: var(--slate-400);
    background: none;
    border: none;
    cursor: pointer;
    white-space: nowrap;
    padding: 2px 4px;
  }
  .recent-clear-all:hover {
    color: var(--slate-700);
    text-decoration: underline;
  }

  /* 2단 필터 탭 & 드라이브 칩 바 */
  .filter-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 14px;
    background: #F8FAFC;
    border-bottom: 1px solid var(--slate-200);
    flex-shrink: 0;
  }
  body.is-idle-bar .filter-bar {
    display: none;
  }

  .seg-tabs {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    background: #E2E8F0;
    border-radius: 10px;
  }

  .seg-tab {
    height: 27px;
    padding: 0 10px;
    border-radius: 7.5px;
    border: none;
    background: transparent;
    color: var(--slate-600);
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    transition: all 0.14s ease;
  }
  .seg-tab:hover {
    color: var(--slate-900);
  }
  .seg-tab.active {
    background: #FFFFFF;
    color: var(--teal-700);
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1);
  }
  .seg-cnt {
    font-size: 10.5px;
    font-weight: 800;
    padding: 0 5px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.06);
    color: var(--slate-500);
  }
  .seg-tab.active .seg-cnt {
    background: var(--bg-mint-hover);
    color: var(--teal-800);
  }

  .filter-right {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .drive-select {
    height: 27px;
    padding: 0 8px;
    border-radius: 8px;
    border: 1px solid var(--slate-300);
    background: #FFFFFF;
    color: var(--slate-700);
    font-family: inherit;
    font-size: 11.5px;
    font-weight: 700;
    outline: none;
    cursor: pointer;
  }
  .drive-select:focus {
    border-color: var(--teal-500);
  }

  .status-pill {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--teal-700);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .status-pill.empty {
    color: #D97706;
  }

  /* 스마트 알림 배너 (인덱싱 진행률 / 외장 USB 드라이브 / 영상 글자 감지) */
  .smart-banners {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0 14px;
    flex-shrink: 0;
  }
  .smart-banners:not(:empty) {
    padding-top: 6px;
    padding-bottom: 2px;
  }
  body.is-idle-bar .smart-banners {
    display: none;
  }

  .banner-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px;
    border-radius: 9px;
    font-size: 11.5px;
    font-weight: 700;
  }
  .banner-mint {
    background: var(--bg-mint-soft);
    border: 1px solid rgba(20, 184, 166, 0.35);
    color: var(--teal-800);
  }
  .banner-amber {
    background: #FFFBEB;
    border: 1px solid #FCD34D;
    color: #92400E;
  }
  .banner-btns {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }
  .banner-btn {
    padding: 3px 9px;
    border-radius: 6px;
    border: 1px solid var(--slate-300);
    background: #FFFFFF;
    color: var(--slate-700);
    font-family: inherit;
    font-size: 11px;
    font-weight: 800;
    cursor: pointer;
  }
  .banner-btn.primary {
    background: var(--teal-600);
    border-color: var(--teal-700);
    color: #FFFFFF;
  }

  /* 3단 메인 본문 */
  .main-stage {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
    background: var(--bg-app);
  }
  body.is-idle-bar .main-stage {
    display: none;
  }

  /* 스플릿 뷰 (좌측 리스트 + 우측 라이브 프리뷰) */
  .results-list-pane {
    flex: 1;
    min-width: 0;
    height: 100%;
    overflow-y: auto;
    padding: 10px 12px 14px 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .results-list-pane::-webkit-scrollbar,
  .preview-pane::-webkit-scrollbar,
  .gallery-grid-pane::-webkit-scrollbar {
    width: 7px;
  }
  .results-list-pane::-webkit-scrollbar-thumb,
  .preview-pane::-webkit-scrollbar-thumb,
  .gallery-grid-pane::-webkit-scrollbar-thumb {
    background: rgba(148, 163, 184, 0.45);
    border-radius: 999px;
  }
  .results-list-pane::-webkit-scrollbar-thumb:hover,
  .preview-pane::-webkit-scrollbar-thumb:hover,
  .gallery-grid-pane::-webkit-scrollbar-thumb:hover {
    background: rgba(100, 116, 139, 0.7);
  }

  /* 결과 아이템 카드 */
  .result-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 8px 10px;
    border-radius: 12px;
    background: #FFFFFF;
    border: 1px solid rgba(226, 232, 240, 0.9);
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.025);
    cursor: pointer;
    transition: background 0.12s ease, border-color 0.12s ease, transform 0.12s ease, box-shadow 0.12s ease;
    flex-shrink: 0;
  }
  .result-card:hover {
    background: #F8FAFC;
    border-color: #CBD5E1;
    box-shadow: 0 3px 8px rgba(15, 23, 42, 0.05);
  }
  .result-card.selected {
    background: var(--bg-mint-soft);
    border-color: rgba(13, 148, 136, 0.55);
    box-shadow: 0 3px 10px rgba(13, 148, 136, 0.1);
  }
  .result-card.selected::before {
    content: '';
    position: absolute;
    left: 0;
    top: 8px;
    bottom: 8px;
    width: 3.5px;
    border-radius: 0 4px 4px 0;
    background: var(--teal-600);
  }

  .card-thumb {
    position: relative;
    width: 48px;
    height: 48px;
    border-radius: 10px;
    background: var(--bg-subtle);
    border: 1px solid rgba(226, 232, 240, 0.9);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    flex-shrink: 0;
  }
  .card-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .vid-play-badge {
    position: absolute;
    right: 3px;
    bottom: 3px;
    padding: 1px 4px;
    border-radius: 4px;
    background: rgba(15, 23, 42, 0.78);
    color: #FFFFFF;
    font-size: 9px;
    font-weight: 800;
  }

  /* 확장자 컬러 아이콘 배지 */
  .ext-icon {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 10.5px;
    font-weight: 900;
    letter-spacing: -0.02em;
  }
  .ext-pdf    { background: #FFF1F2; color: #E11D48; }
  .ext-xls    { background: #ECFDF5; color: #059669; }
  .ext-doc    { background: #EFF6FF; color: #2563EB; }
  .ext-hwp    { background: #F0F9FF; color: #0284C7; }
  .ext-ppt    { background: #FFF7ED; color: #EA580C; }
  .ext-zip    { background: #FFFBEB; color: #D97706; }
  .ext-folder { background: #FEF9C3; color: #CA8A04; font-size: 20px; }
  .ext-etc    { background: #F1F5F9; color: #475569; }

  .card-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .card-title-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .card-title {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--slate-900);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    letter-spacing: -0.015em;
  }
  .card-sub {
    font-size: 11.5px;
    font-weight: 500;
    color: var(--slate-500);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  mark.hl {
    background: var(--amber-mark);
    color: #78350F;
    padding: 0 2px;
    border-radius: 3px;
    font-weight: 800;
  }

  .tag-pill {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 800;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .tag-person {
    background: #CCFBF1;
    color: #0F766E;
  }
  .tag-remote {
    background: #E0F2FE;
    color: #0369A1;
  }
  .tag-ocr {
    background: #F3E8FF;
    color: #7E22CE;
  }

  .card-quick-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
    opacity: 0;
    transition: opacity 0.12s ease;
  }
  .result-card:hover .card-quick-actions,
  .result-card.selected .card-quick-actions {
    opacity: 1;
  }

  .q-btn {
    height: 26px;
    padding: 0 8px;
    border-radius: 7px;
    border: 1px solid var(--slate-200);
    background: #FFFFFF;
    color: var(--slate-700);
    font-family: inherit;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.12s ease;
  }
  .q-btn:hover {
    background: var(--teal-600);
    border-color: var(--teal-600);
    color: #FFFFFF;
  }
  .q-btn.accent {
    background: var(--bg-mint-soft);
    border-color: rgba(13, 148, 136, 0.4);
    color: var(--teal-700);
  }
  .q-btn.accent:hover {
    background: var(--teal-600);
    color: #FFFFFF;
  }

  /* 우측 실시간 라이브 프리뷰 패널 */
  .preview-pane {
    width: 43%;
    min-width: 290px;
    max-width: 460px;
    height: 100%;
    border-left: 1px solid var(--slate-200);
    background: #FFFFFF;
    padding: 14px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  @media (max-width: 720px) {
    .preview-pane {
      display: none !important;
    }
  }

  .pv-media-frame {
    position: relative;
    width: 100%;
    height: 220px;
    border-radius: 12px;
    background: #0F172A;
    border: 1px solid var(--slate-200);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: zoom-in;
    flex-shrink: 0;
  }
  .pv-media-frame img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .pv-zoom-hint {
    position: absolute;
    right: 8px;
    bottom: 8px;
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.72);
    color: #FFFFFF;
    font-size: 10.5px;
    font-weight: 700;
    backdrop-filter: blur(4px);
  }

  .pv-title {
    font-size: 14.5px;
    font-weight: 800;
    color: var(--slate-900);
    line-height: 1.35;
    word-break: break-all;
  }
  .pv-path {
    font-size: 11.5px;
    color: var(--slate-500);
    word-break: break-all;
    line-height: 1.4;
    background: var(--bg-subtle);
    padding: 6px 9px;
    border-radius: 8px;
  }

  .pv-doc-paper {
    flex: 1;
    min-height: 140px;
    max-height: 270px;
    overflow-y: auto;
    padding: 12px;
    border-radius: 11px;
    background: #F8FAFC;
    border: 1px solid var(--slate-200);
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--slate-800);
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
    -webkit-user-select: text;
  }

  .pv-actions-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: auto;
    padding-top: 4px;
  }
  .pv-btn {
    height: 32px;
    padding: 0 11px;
    border-radius: 9px;
    border: 1px solid var(--slate-300);
    background: #FFFFFF;
    color: var(--slate-800);
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: all 0.13s ease;
  }
  .pv-btn:hover {
    background: var(--bg-subtle);
    border-color: var(--slate-400);
  }
  .pv-btn.primary {
    background: linear-gradient(135deg, #14B8A6 0%, #0D9488 100%);
    border-color: var(--teal-700);
    color: #FFFFFF;
    box-shadow: 0 2px 5px rgba(13, 148, 136, 0.22);
  }
  .pv-btn.primary:hover {
    filter: brightness(1.05);
  }
  .pv-btn.paste {
    background: #FEF08A;
    border-color: #EAB308;
    color: #713F12;
  }

  /* 크게(갤러리) 그리드 뷰 */
  .gallery-grid-pane {
    flex: 1;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    padding: 14px;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(196px, 1fr));
    grid-auto-rows: max-content;
    gap: 12px;
  }

  .gal-card {
    background: #FFFFFF;
    border: 1px solid var(--slate-200);
    border-radius: 14px;
    overflow: hidden;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
    transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
  }
  .gal-card:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 18px rgba(15, 23, 42, 0.08);
    border-color: rgba(20, 184, 166, 0.5);
  }
  .gal-card.selected {
    border: 2px solid var(--teal-600);
    box-shadow: 0 6px 16px rgba(13, 148, 136, 0.16);
  }

  .gal-thumb {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 3;
    background: var(--bg-subtle);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .gal-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform 0.24s ease;
  }
  .gal-card:hover .gal-thumb img {
    transform: scale(1.04);
  }
  .gal-hover-bar {
    position: absolute;
    top: 7px;
    right: 7px;
    display: flex;
    gap: 4px;
    opacity: 0;
    transition: opacity 0.14s ease;
  }
  .gal-card:hover .gal-hover-bar {
    opacity: 1;
  }
  .gal-mini-btn {
    padding: 3px 7px;
    border-radius: 7px;
    border: none;
    background: rgba(15, 23, 42, 0.76);
    color: #FFFFFF;
    font-family: inherit;
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
    backdrop-filter: blur(4px);
  }
  .gal-mini-btn:hover {
    background: var(--teal-600);
  }

  .gal-info {
    padding: 9px 11px 10px 11px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .gal-name {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--slate-900);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .gal-sub {
    font-size: 11px;
    color: var(--slate-500);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* 빈 상태 */
  .empty-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 36px 20px;
    text-align: center;
    color: var(--slate-500);
  }
  .empty-icon {
    width: 48px;
    height: 48px;
    border-radius: 16px;
    background: var(--bg-mint-soft);
    color: var(--teal-600);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 22px;
    margin-bottom: 4px;
  }
  .empty-title {
    font-size: 14.5px;
    font-weight: 800;
    color: var(--slate-800);
  }
  .empty-desc {
    font-size: 12.5px;
    color: var(--slate-500);
    max-width: 340px;
    line-height: 1.5;
  }

  /* 하단 키보드 단축키 가이드 푸터 */
  .bottom-hint-bar {
    height: 28px;
    padding: 0 14px;
    background: #FFFFFF;
    border-top: 1px solid var(--slate-200);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 600;
    color: var(--slate-500);
    flex-shrink: 0;
  }
  body.is-idle-bar .bottom-hint-bar {
    display: none;
  }
  .kbd-group {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  kbd {
    display: inline-block;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--bg-subtle);
    border: 1px solid var(--slate-300);
    font-family: inherit;
    font-size: 10px;
    font-weight: 800;
    color: var(--slate-700);
    margin-right: 3px;
  }

  /* 프로스티드 글래스 우클릭 컨텍스트 메뉴 */
  .ctx-menu {
    position: fixed;
    z-index: 9500;
    min-width: 236px;
    max-width: 290px;
    padding: 5px;
    background: rgba(255, 255, 255, 0.97);
    backdrop-filter: blur(18px);
    border: 1px solid rgba(13, 148, 136, 0.35);
    border-radius: 12px;
    box-shadow: 0 12px 30px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.06);
    display: none;
    flex-direction: column;
    animation: menuPop 0.11s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .ctx-menu.open {
    display: flex;
  }
  @keyframes menuPop {
    from { opacity: 0; transform: scale(0.96) translateY(-3px); }
    to   { opacity: 1; transform: scale(1) translateY(0); }
  }

  .ctx-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 10px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--slate-800);
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition: background 0.1s ease, color 0.1s ease;
  }
  .ctx-item:hover:not(.disabled) {
    background: var(--bg-mint-soft);
    color: var(--teal-800);
  }
  .ctx-item.accent {
    color: var(--teal-700);
    font-weight: 700;
  }
  .ctx-item.warn {
    color: #B45309;
    font-weight: 700;
  }
  .ctx-item.disabled {
    color: var(--slate-400);
    cursor: default;
  }
  .ctx-badge {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--slate-400);
    flex-shrink: 0;
  }
  .ctx-sep {
    height: 1px;
    background: var(--slate-200);
    margin: 4px 6px;
  }

  /* 모달 오버레이 (사진 확대 라이트박스 & 영상 글자뽑기) */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9200;
    background: rgba(15, 23, 42, 0.68);
    backdrop-filter: blur(6px);
    display: none;
    align-items: center;
    justify-content: center;
    padding: 18px;
  }
  .modal-backdrop.open {
    display: flex;
  }
  .modal-card {
    width: 100%;
    max-width: 780px;
    max-height: 92%;
    background: #FFFFFF;
    border-radius: 16px;
    border: 1px solid rgba(20, 184, 166, 0.4);
    box-shadow: 0 20px 45px rgba(15, 23, 42, 0.32);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .modal-hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 11px 15px;
    background: #F8FAFC;
    border-bottom: 1px solid var(--slate-200);
  }
  .modal-title {
    font-size: 13.5px;
    font-weight: 800;
    color: var(--teal-800);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .modal-body {
    flex: 1;
    min-height: 0;
    padding: 14px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .ocr-textarea {
    width: 100%;
    min-height: 220px;
    flex: 1;
    padding: 12px;
    border-radius: 10px;
    border: 1px solid var(--slate-300);
    background: #F8FAFC;
    font-family: inherit;
    font-size: 13px;
    line-height: 1.65;
    color: var(--slate-900);
    resize: none;
    outline: none;
    user-select: text;
    -webkit-user-select: text;
  }
  .lightbox-img-wrap {
    flex: 1;
    min-height: 260px;
    background: #0F172A;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .lightbox-img-wrap img {
    max-width: 100%;
    max-height: 68vh;
    object-fit: contain;
  }

  /* 인앱 미니 토스트 */
  .mini-toast {
    position: fixed;
    left: 50%;
    bottom: 38px;
    transform: translateX(-50%) translateY(10px);
    z-index: 9800;
    padding: 8px 15px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.92);
    color: #FFFFFF;
    font-size: 12px;
    font-weight: 700;
    box-shadow: 0 6px 18px rgba(15, 23, 42, 0.25);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.16s ease, transform 0.16s ease;
    white-space: nowrap;
  }
  .mini-toast.show {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
  }
</style>
</head>
<body class="is-idle-bar">
  <!-- 8방향 창 크기 조절 히트존 -->
  <div class="rz-zone rz-n" data-edge="n"></div>
  <div class="rz-zone rz-s" data-edge="s"></div>
  <div class="rz-zone rz-w" data-edge="w"></div>
  <div class="rz-zone rz-e" data-edge="e"></div>
  <div class="rz-zone rz-nw" data-edge="nw"></div>
  <div class="rz-zone rz-ne" data-edge="ne"></div>
  <div class="rz-zone rz-sw" data-edge="sw"></div>
  <div class="rz-zone rz-se" data-edge="se"></div>
  <div class="se-grip-indicator"></div>

  <div class="app-shell" id="appShell">
    <!-- 1단 헤더 -->
    <header class="top-header" id="topHeader">
      <div class="brand-drag-handle" id="dragHandle" title="드래그하여 창 위치 이동">
        <div class="ghost-mascot-wrap">
          <img id="ghostIconImg" src="" alt="👻" />
        </div>
        <div class="brand-badge">
          <span id="brandTitle">귀신검색</span>
          <span class="brand-dot"></span>
        </div>
      </div>

      <div class="search-capsule">
        <svg class="search-loupe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="7.5"></circle>
          <line x1="20" y1="20" x2="16.35" y2="16.35"></line>
        </svg>
        <input
          id="searchInput"
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder="파일 이름 몰라도 계약서 문장·사진 속 글자·인물로 1초 검색..."
        />
        <button type="button" class="clear-btn" id="clearBtn" title="검색어 지우기">✕</button>
        <button type="button" class="search-go-btn" id="searchGoBtn">검색</button>
      </div>

      <div class="win-actions">
        <button type="button" class="mode-toggle-btn" id="modeToggleBtn" title="스플릿 보기 ↔ 갤러리 크게 보기 전환">
          <span id="modeToggleIcon">⤢</span>
          <span id="modeToggleLabel">갤러리 크게</span>
        </button>
        <button type="button" class="win-close-btn" id="winCloseBtn" title="귀신검색창 닫기 (Esc)">✕</button>
      </div>
    </header>

    <!-- 최근 검색어 슬림 알약 바 -->
    <div class="recent-bar" id="recentBar"></div>

    <!-- 2단 카테고리 필터 & 드라이브 선택 -->
    <div class="filter-bar" id="filterBar">
      <div class="seg-tabs" id="segTabs">
        <button type="button" class="seg-tab active" data-filter="all">전체 <span class="seg-cnt" id="cnt-all">0</span></button>
        <button type="button" class="seg-tab" data-filter="doc">📄 문서 <span class="seg-cnt" id="cnt-doc">0</span></button>
        <button type="button" class="seg-tab" data-filter="image">🖼️ 사진 <span class="seg-cnt" id="cnt-image">0</span></button>
        <button type="button" class="seg-tab" data-filter="video">🎬 동영상 <span class="seg-cnt" id="cnt-video">0</span></button>
        <button type="button" class="seg-tab" data-filter="folder">📁 폴더 <span class="seg-cnt" id="cnt-folder">0</span></button>
      </div>
      <div class="filter-right">
        <select class="drive-select" id="driveSelect" title="드라이브 · 기기 필터">
          <option value="ALL">전체 위치</option>
        </select>
        <span class="status-pill" id="statusPill"></span>
      </div>
    </div>

    <!-- 스마트 배너 (인덱싱 / USB / 영상 글자 알림) -->
    <div class="smart-banners" id="smartBanners"></div>

    <!-- 3단 본문 -->
    <main class="main-stage" id="mainStage">
      <div class="results-list-pane" id="resultsListPane"></div>
      <aside class="preview-pane" id="previewPane"></aside>
      <div class="gallery-grid-pane" id="galleryGridPane" style="display:none;"></div>
    </main>

    <!-- [SSOT v5.3] 무료 유저 스캔 PDF 1줄 넛지 배너 -->
    <div id="scanPdfNudgeBar" style="display:none;padding:6px 14px;background:#FFFBEB;border-top:1px solid #FDE68A;color:#92400E;font-size:11.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>

    <!-- [클레임 리스크 1번] 동영상 Pro 작업 진행 상태 1줄 배너 -->
    <div id="videoProStatusBar" style="display:none;padding:6px 14px;background:#F0FDFA;border-top:1px solid #99F6E4;color:#0F766E;font-size:11.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>

    <!-- 하단 단축키 가이드 -->
    <footer class="bottom-hint-bar" id="bottomHintBar">
      <div class="kbd-group">
        <span><kbd>↑↓</kbd>선택 이동</span>
        <span><kbd>Enter</kbd>원본 열기</span>
        <span><kbd>우클릭</kbd>맞춤 메뉴</span>
        <span><kbd>Esc</kbd>창 닫기</span>
      </div>
      <span id="trialBadgeText" style="color:#0F766E;font-weight:700;"></span>
    </footer>
  </div>

  <!-- 우클릭 컨텍스트 메뉴 -->
  <div class="ctx-menu" id="ctxMenu"></div>

  <!-- 모달 (사진 라이트박스 / 영상 글자뽑기) -->
  <div class="modal-backdrop" id="modalBackdrop">
    <div class="modal-card" id="modalCard">
      <div class="modal-hdr">
        <span class="modal-title" id="modalTitle">미리보기</span>
        <button type="button" class="pv-btn" id="modalCloseBtn">✕ 닫기</button>
      </div>
      <div class="modal-body" id="modalBody"></div>
    </div>
  </div>

  <div class="mini-toast" id="miniToast"></div>

<script>
(() => {
  const params = new URLSearchParams(window.location.search);
  const TOKEN = params.get('t') || '';
  const API_HEADERS = { 'Content-Type': 'application/json', 'X-Ghosti-UI2-Token': TOKEN };

  const PLACEHOLDERS = [
    '파일 이름 몰라도 계약서 속 문장·위약금 조항으로 1초 검색...',
    '찍어둔 영수증·명함·표 사진 속 글자로 바로 찾아보세요...',
    '얼굴 인식키에 등록한 가족·지인 이름으로 사진 모아보기...',
    '녹화된 회의·강의 동영상 화면 속 발표자료 글자 검색...',
    '초성(ㄱㅇㅅ)·한영 오타로 쳐도 귀신같이 알아듣고 찾아요!'
  ];
  let phIdx = 0;

  const state = {
    mode: 'compact',        // 'compact' | 'large'
    stage: 'small',         // 'small' | 'medium' | 'large'
    idleBar: true,
    query: '',
    filter: 'all',
    drive: 'ALL',
    items: [],
    counts: { all: 0, doc: 0, image: 0, video: 0, folder: 0 },
    drives: ['ALL'],
    selectedIdx: 0,
    recentSearches: [],
    isInputContext: false,
    soundEnabled: true,
    ocrAllowed: true,
    labelerAllowed: true,
    trialBadge: '',
    indexingBanner: null,
    extDriveBanner: null,
    docSnippetCache: {},
    maskSensitive: true,
    tempExpandedForMenu: false,
  };

  const el = {
    body: document.body,
    ghostIconImg: document.getElementById('ghostIconImg'),
    brandTitle: document.getElementById('brandTitle'),
    topHeader: document.getElementById('topHeader'),
    dragHandle: document.getElementById('dragHandle'),
    searchInput: document.getElementById('searchInput'),
    clearBtn: document.getElementById('clearBtn'),
    searchGoBtn: document.getElementById('searchGoBtn'),
    modeToggleBtn: document.getElementById('modeToggleBtn'),
    modeToggleIcon: document.getElementById('modeToggleIcon'),
    modeToggleLabel: document.getElementById('modeToggleLabel'),
    winCloseBtn: document.getElementById('winCloseBtn'),
    recentBar: document.getElementById('recentBar'),
    segTabs: document.getElementById('segTabs'),
    driveSelect: document.getElementById('driveSelect'),
    statusPill: document.getElementById('statusPill'),
    smartBanners: document.getElementById('smartBanners'),
    resultsListPane: document.getElementById('resultsListPane'),
    previewPane: document.getElementById('previewPane'),
    galleryGridPane: document.getElementById('galleryGridPane'),
    trialBadgeText: document.getElementById('trialBadgeText'),
    ctxMenu: document.getElementById('ctxMenu'),
    modalBackdrop: document.getElementById('modalBackdrop'),
    modalTitle: document.getElementById('modalTitle'),
    modalBody: document.getElementById('modalBody'),
    modalCloseBtn: document.getElementById('modalCloseBtn'),
    miniToast: document.getElementById('miniToast'),
  };

  el.ghostIconImg.src = `/asset/icon?t=${encodeURIComponent(TOKEN)}`;

  setInterval(() => {
    if (document.activeElement !== el.searchInput && !el.searchInput.value) {
      phIdx = (phIdx + 1) % PLACEHOLDERS.length;
      el.searchInput.placeholder = PLACEHOLDERS[phIdx];
    }
  }, 5500);

  let toastTimer = null;
  function showToast(msg, ms = 2000) {
    if (!msg) return;
    el.miniToast.textContent = msg;
    el.miniToast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.miniToast.classList.remove('show'), ms);
  }

  async function postApi(path, payload = {}) {
    try {
      const r = await fetch(path, {
        method: 'POST',
        headers: API_HEADERS,
        body: JSON.stringify(payload),
      });
      return await r.json();
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function highlightText(rawText, query) {
    const safe = escapeHtml(rawText || '');
    const q = String(query || '').trim();
    if (!q) return safe;
    const terms = q
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 1)
      .slice(0, 5);
    if (!terms.length) return safe;
    const pattern = terms
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    try {
      const rx = new RegExp(`(${pattern})`, 'gi');
      return safe.replace(rx, '<mark class="hl">$1</mark>');
    } catch {
      return safe;
    }
  }

  function thumbUrl(filePath, mode = 'small') {
    return `/thumb?p=${encodeURIComponent(filePath || '')}&mode=${mode}&t=${encodeURIComponent(TOKEN)}`;
  }

  function resolveExtBadge(item) {
    if (item.kind === 'folder') {
      return { cls: 'ext-folder', label: '📁' };
    }
    const ext = String(item.ext || '').replace('.', '').toUpperCase();
    if (ext === 'PDF') return { cls: 'ext-pdf', label: 'PDF' };
    if (['XLS', 'XLSX', 'CSV', 'GSHEET'].includes(ext)) return { cls: 'ext-xls', label: ext === 'GSHEET' ? 'SHEET' : 'XLS' };
    if (['DOC', 'DOCX', 'GDOC', 'TXT', 'MD'].includes(ext)) return { cls: 'ext-doc', label: ext || 'DOC' };
    if (['HWP', 'HWPX'].includes(ext)) return { cls: 'ext-hwp', label: 'HWP' };
    if (['PPT', 'PPTX', 'GSLIDES'].includes(ext)) return { cls: 'ext-ppt', label: 'PPT' };
    if (['ZIP', '7Z', 'RAR', 'TAR', 'GZ', 'TGZ'].includes(ext)) return { cls: 'ext-zip', label: ext };
    return { cls: 'ext-etc', label: ext.slice(0, 4) || 'FILE' };
  }

  function renderRecentBar() {
    const list = state.recentSearches || [];
    if (!list.length || (state.query.trim().length > 0 && !state.idleBar)) {
      el.recentBar.classList.remove('visible');
      el.recentBar.innerHTML = '';
      return;
    }
    el.recentBar.classList.add('visible');
    const chipsHtml = list
      .map(
        (q) => `
      <div class="recent-chip" data-recent="${escapeHtml(q)}">
        <span>${escapeHtml(q)}</span>
        <span class="recent-chip-del" data-recent-del="${escapeHtml(q)}" title="삭제">✕</span>
      </div>`
      )
      .join('');
    el.recentBar.innerHTML = `
      <span class="recent-label">🕒 최근</span>
      ${chipsHtml}
      <button type="button" class="recent-clear-all" id="recentClearAllBtn">전체 지우기</button>
    `;
  }

  function renderBanners() {
    const parts = [];
    const idx = state.indexingBanner;
    if (idx && idx.active && idx.pct > 0 && idx.pct < 100) {
      parts.push(`
        <div class="banner-row banner-mint">
          <span>⚡ 내 PC 문서·사진 초고속 색인 중 (${idx.pct}%) — 찾으시는 파일은 지금도 바로 검색됩니다</span>
        </div>
      `);
    }
    const ext = state.extDriveBanner;
    if (ext && ext.status === 'prompt') {
      parts.push(`
        <div class="banner-row banner-mint">
          <span>🔌 외장 드라이브(${escapeHtml(ext.drive)}) 감지됨 · 약 ${ext.est_files || 0}개 파일도 귀신검색에 연결할까요?</span>
          <div class="banner-btns">
            <button type="button" class="banner-btn primary" data-usb-dec="include" data-usb-vid="${escapeHtml(ext.vol_id || '')}">연결하기</button>
            <button type="button" class="banner-btn" data-usb-dec="exclude" data-usb-vid="${escapeHtml(ext.vol_id || '')}">제외</button>
          </div>
        </div>
      `);
    } else if (ext && ext.status === 'indexing') {
      parts.push(`
        <div class="banner-row banner-amber">
          <span>⏳ 외장 드라이브(${escapeHtml(ext.drive)}) 색인 중 (${ext.pct || 10}%) — 완료 전까지 USB를 분리하지 마세요</span>
        </div>
      `);
    }
    const hasRichVideoOcr = state.items.some((it) => it.kind === 'video' && (it.video_ocr_lines || 0) >= 2);
    if (hasRichVideoOcr) {
      parts.push(`
        <div class="banner-row banner-mint">
          <span>✨ 화면 속 글자가 풍부한 영상이 감지되었어요! [✨ 글자뽑기]를 누르면 발표자료·자막을 통째로 복사합니다.</span>
        </div>
      `);
    }
    el.smartBanners.innerHTML = parts.join('');
  }

  function syncHeaderAndFilterChrome() {
    const isLarge = state.mode === 'large' || state.stage === 'large';
    el.body.classList.toggle('is-idle-bar', Boolean(state.idleBar));
    el.brandTitle.textContent = state.idleBar ? '귀검창' : '귀신검색';
    el.modeToggleBtn.classList.toggle('is-large', isLarge);
    el.modeToggleIcon.textContent = isLarge ? '⤡' : '⤢';
    el.modeToggleLabel.textContent = isLarge ? '스플릿 작게' : '갤러리 크게';
    el.clearBtn.classList.toggle('visible', el.searchInput.value.length > 0);
    el.trialBadgeText.textContent = state.trialBadge || '';

    for (const btn of el.segTabs.querySelectorAll('.seg-tab')) {
      const fk = btn.getAttribute('data-filter');
      btn.classList.toggle('active', fk === state.filter);
      const cntSpan = document.getElementById(`cnt-${fk}`);
      if (cntSpan) cntSpan.textContent = String(state.counts[fk] ?? 0);
    }

    // 드라이브 셀렉트 동기화
    const curDrives = state.drives || ['ALL'];
    const existingOpts = Array.from(el.driveSelect.options).map((o) => o.value).join(',');
    if (existingOpts !== curDrives.join(',')) {
      el.driveSelect.innerHTML = curDrives
        .map((d) => {
          let lbl = d;
          if (d === 'ALL') lbl = '전체 위치';
          else if (d === 'C') lbl = '💻 C: 내 PC';
          else if (d === 'G') lbl = '☁️ G: 구글 드라이브';
          else if (d === 'S') lbl = '🏢 S: 팀 드라이브';
          else if (d === 'REMOTE') lbl = '📱 연결 기기';
          else lbl = `💾 ${d}: 드라이브`;
          return `<option value="${escapeHtml(d)}">${escapeHtml(lbl)}</option>`;
        })
        .join('');
    }
    el.driveSelect.value = curDrives.includes(state.drive) ? state.drive : 'ALL';

    if (!state.query.trim()) {
      el.statusPill.className = 'status-pill';
      el.statusPill.textContent = state.items.length ? `최근 파일 ${state.items.length}건` : '';
    } else if (state.items.length > 0) {
      el.statusPill.className = 'status-pill';
      el.statusPill.textContent = `'${state.query.slice(0, 10)}' ${state.counts[state.filter] ?? state.items.length}건`;
    } else {
      el.statusPill.className = 'status-pill empty';
      el.statusPill.textContent = `'${state.query.slice(0, 10)}' 일치 없음`;
    }
  }

  function renderMainResults() {
    renderRecentBar();
    renderBanners();
    syncHeaderAndFilterChrome();
    if (state.idleBar) return;

    const isLarge = state.mode === 'large' || state.stage === 'large';
    if (state.selectedIdx >= state.items.length) {
      state.selectedIdx = Math.max(0, state.items.length - 1);
    }

    if (!state.items.length) {
      el.resultsListPane.style.display = 'flex';
      el.previewPane.style.display = 'none';
      el.galleryGridPane.style.display = 'none';
      el.resultsListPane.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">👻</div>
          <div class="empty-title">${state.query.trim() ? `'${escapeHtml(state.query)}'에 해당하는 파일을 찾지 못했어요` : '표시할 파일이 아직 없습니다'}</div>
          <div class="empty-desc">파일 이름이 기억나지 않아도 문서 안의 단어, 사진 속 글자, 등록한 가족·지인 이름이나 초성으로 편하게 검색해 보세요.</div>
        </div>
      `;
      return;
    }

    if (isLarge) {
      el.resultsListPane.style.display = 'none';
      el.previewPane.style.display = 'none';
      el.galleryGridPane.style.display = 'grid';
      el.galleryGridPane.innerHTML = state.items
        .map((it, idx) => {
          const isVisual = it.kind === 'image' || it.kind === 'video';
          const thumbSrc = it.remote_thumb || (isVisual && it.file_path ? thumbUrl(it.file_path, 'small') : '');
          const badge = resolveExtBadge(it);
          const thumbInner = thumbSrc
            ? `<img src="${thumbSrc}" loading="lazy" decoding="async" alt="" onerror="this.style.display='none'" />`
            : `<div class="ext-icon ${badge.cls}" style="font-size:18px;">${badge.label}</div>`;
          const quickBtn =
            it.kind === 'image' && it.file_path
              ? `<button type="button" class="gal-mini-btn" data-act="photo_ocr" data-idx="${idx}">📝 OCR</button>`
              : it.kind === 'video' && it.file_path
              ? `<button type="button" class="gal-mini-btn" data-act="video_ocr" data-idx="${idx}">✨ 글자</button>`
              : it.is_archive && it.file_path
              ? `<button type="button" class="gal-mini-btn" data-act="smart_unzip" data-idx="${idx}">📦 풀기</button>`
              : '';
          return `
            <div class="gal-card ${idx === state.selectedIdx ? 'selected' : ''}" data-card-idx="${idx}">
              <div class="gal-thumb">
                ${thumbInner}
                ${it.kind === 'video' ? '<span class="vid-play-badge">▶ 영상</span>' : ''}
                <div class="gal-hover-bar">
                  ${quickBtn}
                  ${it.file_path ? `<button type="button" class="gal-mini-btn" data-act="open_folder" data-idx="${idx}" title="폴더 열기">📂</button>` : ''}
                </div>
              </div>
              <div class="gal-info">
                <div class="gal-name">${highlightText(it.name, state.query)}</div>
                <div class="gal-sub">
                  ${it.person_tag ? `<span class="tag-pill tag-person">👤 ${escapeHtml(it.person_tag)}</span> ` : ''}
                  ${it.remote_only ? `<span class="tag-pill tag-remote">📡 ${escapeHtml(it.remote_device_name || '연결기기')}</span> ` : ''}
                  ${escapeHtml(it.rel_time || '')} ${it.parent_name ? '· ' + escapeHtml(it.parent_name) : ''}
                </div>
              </div>
            </div>
          `;
        })
        .join('');
      return;
    }

    // 스플릿 모드 (좌측 리스트 + 우측 라이브 프리뷰)
    el.galleryGridPane.style.display = 'none';
    el.resultsListPane.style.display = 'flex';
    el.previewPane.style.display = 'flex';

    el.resultsListPane.innerHTML = state.items
      .map((it, idx) => {
        const isVisual = it.kind === 'image' || it.kind === 'video';
        const thumbSrc = it.remote_thumb || (isVisual && it.file_path ? thumbUrl(it.file_path, 'small') : '');
        const badge = resolveExtBadge(it);
        const thumbInner = thumbSrc
          ? `<img src="${thumbSrc}" loading="lazy" decoding="async" alt="" onerror="this.style.display='none'" />`
          : `<div class="ext-icon ${badge.cls}">${badge.label}</div>`;

        let quickHtml = '';
        if (it.kind === 'image' && it.file_path) {
          quickHtml += `<button type="button" class="q-btn accent" data-act="photo_ocr" data-idx="${idx}">📝 OCR</button>`;
        } else if (it.kind === 'video' && it.file_path) {
          quickHtml += `<button type="button" class="q-btn accent" data-act="video_ocr" data-idx="${idx}">✨ 글자뽑기</button>`;
        } else if (it.is_archive && it.file_path) {
          quickHtml += `<button type="button" class="q-btn accent" data-act="smart_unzip" data-idx="${idx}">📦 풀기</button>`;
        }
        if (it.file_path) {
          quickHtml += `<button type="button" class="q-btn" data-act="open_folder" data-idx="${idx}" title="폴더 위치 열기">📂</button>`;
        }

        return `
          <div class="result-card ${idx === state.selectedIdx ? 'selected' : ''}" data-card-idx="${idx}">
            <div class="card-thumb">
              ${thumbInner}
              ${it.kind === 'video' ? '<span class="vid-play-badge">▶</span>' : ''}
            </div>
            <div class="card-meta">
              <div class="card-title-row">
                <span class="card-title">${highlightText(it.name, state.query)}</span>
                ${it.person_tag ? `<span class="tag-pill tag-person">👤 ${escapeHtml(it.person_tag)}</span>` : ''}
                ${it.remote_only ? `<span class="tag-pill tag-remote">📡 ${escapeHtml(it.remote_device_name || '연결기기')}</span>` : ''}
                ${(it.video_ocr_lines || 0) >= 2 ? `<span class="tag-pill tag-ocr">✨ 글자 ${it.video_ocr_lines}줄</span>` : ''}
              </div>
              <div class="card-sub">${highlightText(it.snippet || it.sub_info || '', state.query)}</div>
            </div>
            <div class="card-quick-actions">${quickHtml}</div>
          </div>
        `;
      })
      .join('');

    renderPreviewPane();
  }

  async function renderPreviewPane() {
    const it = state.items[state.selectedIdx];
    if (!it) {
      el.previewPane.innerHTML = '';
      return;
    }
    const idxAtCall = state.selectedIdx;
    const isVisual = it.kind === 'image' || it.kind === 'video';
    const previewSrc = it.remote_thumb || (isVisual && it.file_path ? thumbUrl(it.file_path, 'preview') : '');

    let mediaBlock = '';
    if (isVisual && previewSrc) {
      mediaBlock = `
        <div class="pv-media-frame" id="pvMediaZoom" title="클릭하여 크게 보기">
          <img src="${previewSrc}" alt="" />
          <span class="pv-zoom-hint">${it.kind === 'video' ? '▶ 클릭해 원본 재생' : '🔍 클릭해 크게 보기'}</span>
        </div>
      `;
    }

    let bodyBlock = '';
    if (it.kind === 'video' && it.video_ocr_preview) {
      bodyBlock = `<div class="pv-doc-paper">${highlightText(it.video_ocr_preview, state.query)}</div>`;
    } else if (it.kind === 'doc' || it.kind === 'text') {
      const cached = state.docSnippetCache[it.file_path || it.name];
      const textToShow = cached !== undefined ? cached : (it.full_preview || it.snippet || '문서 미리보기를 불러오는 중...');
      bodyBlock = `<div class="pv-doc-paper" id="pvDocPaper">${highlightText(textToShow, state.query)}</div>`;
    } else if (it.snippet) {
      bodyBlock = `<div class="pv-doc-paper" style="min-height:74px;max-height:130px;">${highlightText(it.snippet, state.query)}</div>`;
    }

    const actions = [];
    if (it.file_path) {
      actions.push(`<button type="button" class="pv-btn primary" data-act="open_file" data-idx="${idxAtCall}">▶ ${it.kind === 'folder' ? '폴더 열기' : '원본 열기'}</button>`);
      actions.push(`<button type="button" class="pv-btn" data-act="open_folder" data-idx="${idxAtCall}">📁 위치 보기</button>`);
      if (it.kind !== 'folder') {
        actions.push(`<button type="button" class="pv-btn" data-act="copy_file" data-idx="${idxAtCall}">📋 파일 복사</button>`);
      }
    }
    if (it.kind === 'image' && it.file_path) {
      actions.push(`<button type="button" class="pv-btn" data-act="photo_ocr" data-idx="${idxAtCall}">📝 사진 글자 뽑기(OCR)${state.ocrAllowed ? '' : ' (Pro)'}</button>`);
    }
    if (it.kind === 'video' && it.file_path) {
      actions.push(`<button type="button" class="pv-btn" data-act="video_ocr" data-idx="${idxAtCall}">✨ 영상 글자 통째 뽑기</button>`);
      const proTag = state.ocrAllowed ? '' : ' (Pro)';
      actions.push(`<button type="button" class="pv-btn" data-act="video_trim" data-idx="${idxAtCall}">✂️ ±15초 무인코딩 자르기${proTag}</button>`);
      actions.push(`<button type="button" class="pv-btn" data-act="video_evidence_report" data-idx="${idxAtCall}">📄 증거 리포트(PDF)${proTag}</button>`);
      actions.push(`<button type="button" class="pv-btn" data-act="video_auto_mosaic" data-idx="${idxAtCall}">🕵️ 얼굴·번호판 모자이크${proTag}</button>`);
    }
    if (it.is_archive && it.file_path) {
      actions.push(`<button type="button" class="pv-btn" data-act="smart_unzip" data-idx="${idxAtCall}">📦 1초 안전 압축 풀기</button>`);
    }
    if (state.isInputContext && (it.snippet || it.file_path)) {
      actions.push(`<button type="button" class="pv-btn paste" data-act="paste_to_cursor" data-idx="${idxAtCall}">⏎ 작업 커서에 바로 넣기${state.ocrAllowed ? '' : ' (Pro)'}</button>`);
    }

    const cloudProBadge = (it.is_cloud_or_nas && !state.ocrAllowed)
      ? `<span style="display:inline-block;margin-left:6px;padding:1px 6px;border-radius:99px;font-size:10px;font-weight:700;background:#FEF3C7;color:#B45309;vertical-align:middle;">☁️ 클라우드·NAS (Pro)</span>`
      : '';

    el.previewPane.innerHTML = `
      ${mediaBlock}
      <div class="pv-title">${highlightText(it.name, state.query)}${cloudProBadge}</div>
      <div class="pv-path">${escapeHtml(it.file_path || (it.remote_device_name ? `📡 ${it.remote_device_name} 원격 파일` : ''))}${it.size_label ? ` · ${escapeHtml(it.size_label)}` : ''}${it.rel_time ? ` · ${escapeHtml(it.rel_time)}` : ''}</div>
      ${bodyBlock}
      <div class="pv-actions-grid">${actions.join('')}</div>
    `;

    const zoomBox = document.getElementById('pvMediaZoom');
    if (zoomBox) {
      zoomBox.onclick = () => {
        if (it.kind === 'image') openImageLightbox(it);
        else triggerItemAction('open_file', idxAtCall);
      };
    }

    // 문서 본문 온디맨드 보강 로드
    if ((it.kind === 'doc' || it.kind === 'text') && it.file_path && state.docSnippetCache[it.file_path] === undefined) {
      const res = await postApi('/api/doc-preview', { path: it.file_path, query: state.query, mask: state.maskSensitive });
      if (res && res.ok && typeof res.preview === 'string') {
        state.docSnippetCache[it.file_path] = res.preview;
        if (state.selectedIdx === idxAtCall) {
          const paper = document.getElementById('pvDocPaper');
          if (paper) paper.innerHTML = highlightText(res.preview, state.query);
        }
      }
    }
  }

  function openImageLightbox(item) {
    const src = item.remote_thumb || thumbUrl(item.file_path, 'preview');
    el.modalTitle.textContent = `🖼️ ${item.name}`;
    el.modalBody.innerHTML = `
      <div class="lightbox-img-wrap">
        <img src="${src}" alt="" />
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        ${item.file_path ? `<button type="button" class="pv-btn" id="lbOcrBtn">📝 사진 글자 뽑기(OCR)</button>` : ''}
        ${item.file_path ? `<button type="button" class="pv-btn" id="lbCopyBtn">📋 사진 파일 복사</button>` : ''}
        ${item.file_path ? `<button type="button" class="pv-btn primary" id="lbOpenBtn">▶ 원본 앱으로 열기</button>` : ''}
      </div>
    `;
    el.modalBackdrop.classList.add('open');
    const ocrB = document.getElementById('lbOcrBtn');
    if (ocrB) ocrB.onclick = () => { closeModal(); postApi('/api/action', { action: 'photo_ocr', path: item.file_path }); };
    const cpB = document.getElementById('lbCopyBtn');
    if (cpB) cpB.onclick = () => { closeModal(); postApi('/api/action', { action: 'copy_file', path: item.file_path }); };
    const opB = document.getElementById('lbOpenBtn');
    if (opB) opB.onclick = () => { closeModal(); postApi('/api/action', { action: 'open_file', path: item.file_path }); };
  }

  async function openVideoOcrModal(item) {
    el.modalTitle.textContent = `✨ 영상 속 화면 글자 뽑기 — ${item.name}`;
    el.modalBody.innerHTML = `
      <textarea class="ocr-textarea" id="vidOcrText" readonly>👻 아기귀신이 영상 구간별 화면 글자(자막·발표자료·간판)를 싹 긁어오는 중이에요...</textarea>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button type="button" class="pv-btn" id="vidFrameCopyBtn">🖼️ 대표 장면 이미지 복사</button>
        <button type="button" class="pv-btn paste" id="vidPasteBtn">⏎ 작업 중이던 커서에 바로 붙여넣기${state.ocrAllowed ? '' : ' (Pro)'}</button>
        <button type="button" class="pv-btn primary" id="vidCopyAllBtn">📋 추출된 글자 전체 복사${state.ocrAllowed ? '' : ' (Pro)'}</button>
      </div>
    `;
    el.modalBackdrop.classList.add('open');
    const ta = document.getElementById('vidOcrText');
    const res = await postApi('/api/video-ocr', { path: item.file_path });
    const fullText = (res && res.ok && res.text) ? res.text : '이 영상에서는 추출 가능한 화면 글자(자막·발표자료·표지판)가 감지되지 않았어요.';
    if (ta) ta.value = fullText;

    const cpBtn = document.getElementById('vidCopyAllBtn');
    if (cpBtn) {
      cpBtn.onclick = async () => {
        const r = await postApi('/api/action', { action: 'copy_text_stay', text: fullText });
        if (r && r.ok) {
          showToast('✓ 영상 속 글자 전체를 클립보드에 복사했습니다!');
        } else {
          showToast((r && r.toast) || '👑 OCR·글자 원클릭 복사는 귀신 Pro 전용 기능입니다.');
        }
      };
    }
    const pstBtn = document.getElementById('vidPasteBtn');
    if (pstBtn) {
      pstBtn.onclick = async () => {
        const r = await postApi('/api/action', { action: 'paste_to_cursor', text: fullText });
        if (r && r.ok) {
          closeModal();
        } else {
          showToast((r && r.toast) || '👑 커서 바로 꽂기는 귀신 Pro 전용 기능입니다.');
        }
      };
    }
    const frmBtn = document.getElementById('vidFrameCopyBtn');
    if (frmBtn) {
      frmBtn.onclick = async () => {
        const r2 = await postApi('/api/action', { action: 'copy_video_frame', path: item.file_path });
        showToast(r2 && r2.ok ? '🖼️ 영상 장면을 클립보드에 복사했습니다!' : '⚠️ 장면 복사에 실패했습니다.');
      };
    }
  }

  function closeModal() {
    el.modalBackdrop.classList.remove('open');
  }
  el.modalCloseBtn.onclick = closeModal;
  el.modalBackdrop.onclick = (e) => {
    if (e.target === el.modalBackdrop) closeModal();
  };

  async function triggerItemAction(act, idx) {
    const item = state.items[idx];
    if (!item) return;
    if (act === 'video_ocr') {
      await openVideoOcrModal(item);
      return;
    }
    let centerSec = 0;
    if (act === 'video_trim' || act === 'video_evidence_report') {
      const vidEl = el.previewPane ? el.previewPane.querySelector('video') : null;
      if (vidEl && typeof vidEl.currentTime === 'number' && vidEl.currentTime > 0.5) {
        centerSec = vidEl.currentTime;
      }
    }
    const res = await postApi('/api/action', {
      action: act,
      path: item.file_path || '',
      text: item.raw_text || item.snippet || item.name || '',
      query: state.query || '',
      center_sec: centerSec,
      video_ocr_preview: item.video_ocr_preview || '',
      kind: item.kind || 'doc',
      remote_only: Boolean(item.remote_only),
      remote_device_name: item.remote_device_name || '',
    });
    if (res && res.toast) showToast(res.toast);
    if (act === 'video_trim' || act === 'video_evidence_report' || act === 'video_auto_mosaic') {
      if (res && res.started) startVideoProStatusPoll();
    }
    if (act === 'smart_unzip' && res && res.ok) {
      setTimeout(() => runSearch(state.query, { keepSelection: true }), 900);
    }
  }

  let videoProPollTimer = null;
  function setVideoProButtonsDisabled(disabled) {
    if (!el.previewPane) return;
    el.previewPane.querySelectorAll('button[data-act="video_trim"],button[data-act="video_evidence_report"],button[data-act="video_auto_mosaic"]').forEach((btn) => {
      btn.disabled = Boolean(disabled);
      btn.style.opacity = disabled ? '0.55' : '';
      btn.style.cursor = disabled ? 'not-allowed' : '';
    });
  }
  async function pollVideoProStatusOnce() {
    const bar = document.getElementById('videoProStatusBar');
    try {
      const data = await postApi('/api/video-pro-status', {});
      if (data && data.active && Array.isArray(data.jobs) && data.jobs.length > 0) {
        const j = data.jobs[0];
        const pctStr = j.percent > 0 ? `${j.percent}%` : `${j.elapsed_sec}초 경과`;
        if (bar) {
          bar.textContent = `⏳ ${j.label} (${j.file_name}) · ${pctStr}`;
          bar.style.display = 'block';
        }
        setVideoProButtonsDisabled(true);
        return true;
      }
    } catch (_) {}
    if (bar) {
      bar.textContent = '';
      bar.style.display = 'none';
    }
    setVideoProButtonsDisabled(false);
    if (videoProPollTimer) {
      clearInterval(videoProPollTimer);
      videoProPollTimer = null;
    }
    return false;
  }
  function startVideoProStatusPoll() {
    setVideoProButtonsDisabled(true);
    pollVideoProStatusOnce();
    if (!videoProPollTimer) {
      videoProPollTimer = setInterval(pollVideoProStatusOnce, 800);
    }
  }

  // 검색 실행 (디바운스 + 즉시 반영)
  let searchSeq = 0;
  let debounceTimer = null;
  async function runSearch(qStr, opts = {}) {
    const seq = ++searchSeq;
    state.query = qStr;
    const res = await postApi('/api/search', {
      query: qStr,
      filter: state.filter,
      drive: state.drive,
      mode: state.mode,
      commit_recent: Boolean(opts.commitRecent),
      manual_expand: Boolean(opts.manualExpand),
    });
    if (seq !== searchSeq || !res || !res.ok) return;
    state.idleBar = Boolean(res.idle_bar);
    state.mode = res.mode || state.mode;
    state.stage = res.stage || state.stage;
    state.items = res.items || [];
    state.counts = res.counts || { all: 0, doc: 0, image: 0, video: 0, folder: 0 };
    state.drives = res.drives || ['ALL'];
    state.recentSearches = res.recent_searches || [];
    state.isInputContext = Boolean(res.is_input_context);
    state.soundEnabled = Boolean(res.sound_enabled);
    state.ocrAllowed = Boolean(res.ocr_allowed);
    state.labelerAllowed = Boolean(res.labeler_allowed);
    state.trialBadge = res.trial_badge || '';
    state.indexingBanner = res.indexing_banner || null;
    state.extDriveBanner = res.ext_drive_banner || null;
    state.scanPdfNudge = String(res.scan_pdf_nudge || '').trim();
    const nudgeEl = document.getElementById('scanPdfNudgeBar');
    if (nudgeEl) {
      if (state.scanPdfNudge && !state.ocrAllowed && !state.idleBar) {
        nudgeEl.textContent = state.scanPdfNudge;
        nudgeEl.style.display = 'block';
      } else {
        nudgeEl.textContent = '';
        nudgeEl.style.display = 'none';
      }
    }
    if (!opts.keepSelection) state.selectedIdx = 0;
    renderMainResults();
  }

  // [SSOT v5.3 + 클레임 리스크 3번] 무료 유저 미리보기/모달 본문 마우스 드래그 Ctrl+C 복사 차단 + 무료 대안 병기
  document.addEventListener('copy', (e) => {
    if (state.ocrAllowed) return;
    const active = document.activeElement;
    if (active === el.searchInput) return;
    e.preventDefault();
    showToast('👑 미리보기 문구·표·OCR 복사는 귀신 Pro 전용입니다 · 무료로 [▶ 원본 열기]는 언제든 가능해요');
  });

  function scheduleSearch(val) {
    el.clearBtn.classList.toggle('visible', val.length > 0);
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => runSearch(val), val.trim() ? 65 : 10);
  }

  el.searchInput.addEventListener('input', (e) => {
    scheduleSearch(e.target.value);
  });

  el.clearBtn.onclick = () => {
    el.searchInput.value = '';
    el.searchInput.focus();
    runSearch('');
  };

  el.searchGoBtn.onclick = () => {
    const q = el.searchInput.value.trim();
    runSearch(q, { commitRecent: Boolean(q), manualExpand: true });
  };

  el.modeToggleBtn.onclick = async () => {
    const nextMode = (state.mode === 'large' || state.stage === 'large') ? 'compact' : 'large';
    state.mode = nextMode;
    await postApi('/api/action', { action: 'set_mode', mode: nextMode, query: el.searchInput.value });
    runSearch(el.searchInput.value, { manualExpand: nextMode === 'large', keepSelection: true });
  };

  el.winCloseBtn.onclick = () => {
    postApi('/api/action', { action: 'close' });
  };

  el.segTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-tab');
    if (!btn) return;
    state.filter = btn.getAttribute('data-filter') || 'all';
    runSearch(el.searchInput.value, { manualExpand: true });
  });

  el.driveSelect.addEventListener('change', () => {
    state.drive = el.driveSelect.value || 'ALL';
    runSearch(el.searchInput.value, { manualExpand: true });
  });

  el.recentBar.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-recent-del]');
    if (delBtn) {
      e.stopPropagation();
      const term = delBtn.getAttribute('data-recent-del');
      const r = await postApi('/api/action', { action: 'recent_remove', query: term });
      if (r && Array.isArray(r.recent_searches)) {
        state.recentSearches = r.recent_searches;
        renderRecentBar();
      }
      return;
    }
    if (e.target.id === 'recentClearAllBtn') {
      const r = await postApi('/api/action', { action: 'recent_clear' });
      state.recentSearches = (r && r.recent_searches) || [];
      renderRecentBar();
      return;
    }
    const chip = e.target.closest('[data-recent]');
    if (chip) {
      const term = chip.getAttribute('data-recent') || '';
      el.searchInput.value = term;
      runSearch(term, { commitRecent: true, manualExpand: true });
    }
  });

  el.smartBanners.addEventListener('click', async (e) => {
    const usbBtn = e.target.closest('[data-usb-dec]');
    if (!usbBtn) return;
    const dec = usbBtn.getAttribute('data-usb-dec');
    const vid = usbBtn.getAttribute('data-usb-vid');
    await postApi('/api/action', { action: 'usb_decide', decision: dec, vol_id: vid });
    runSearch(el.searchInput.value, { keepSelection: true });
  });

  // 카드 클릭 / 더블클릭 / 우클릭 이벤트 위임
  function handleResultContainerClick(e) {
    const actBtn = e.target.closest('[data-act]');
    if (actBtn) {
      e.stopPropagation();
      const act = actBtn.getAttribute('data-act');
      const idx = Number(actBtn.getAttribute('data-idx') || 0);
      triggerItemAction(act, idx);
      return;
    }
    const card = e.target.closest('[data-card-idx]');
    if (!card) return;
    const idx = Number(card.getAttribute('data-card-idx') || 0);
    if (state.selectedIdx === idx && (state.mode === 'large' || state.stage === 'large')) {
      const it = state.items[idx];
      if (it && it.kind === 'image') openImageLightbox(it);
      else triggerItemAction('open_file', idx);
      return;
    }
    state.selectedIdx = idx;
    for (const c of document.querySelectorAll('[data-card-idx]')) {
      c.classList.toggle('selected', Number(c.getAttribute('data-card-idx')) === idx);
    }
    if (state.mode !== 'large' && state.stage !== 'large') {
      renderPreviewPane();
    }
  }

  function handleResultContainerDblClick(e) {
    const card = e.target.closest('[data-card-idx]');
    if (!card) return;
    const idx = Number(card.getAttribute('data-card-idx') || 0);
    triggerItemAction('open_file', idx);
  }

  el.resultsListPane.addEventListener('click', handleResultContainerClick);
  el.resultsListPane.addEventListener('dblclick', handleResultContainerDblClick);
  el.galleryGridPane.addEventListener('click', handleResultContainerClick);
  el.galleryGridPane.addEventListener('dblclick', handleResultContainerDblClick);
  el.previewPane.addEventListener('click', (e) => {
    const actBtn = e.target.closest('[data-act]');
    if (!actBtn) return;
    const act = actBtn.getAttribute('data-act');
    const idx = Number(actBtn.getAttribute('data-idx') || state.selectedIdx);
    triggerItemAction(act, idx);
  });

  // ── 프로스티드 글래스 우클릭 컨텍스트 메뉴 ──
  async function closeCtxMenu() {
    if (!el.ctxMenu.classList.contains('open')) return;
    el.ctxMenu.classList.remove('open');
    if (state.tempExpandedForMenu) {
      state.tempExpandedForMenu = false;
      await postApi('/api/action', { action: 'restore_from_menu' });
    }
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#ctxMenu')) closeCtxMenu();
  });

  document.addEventListener('contextmenu', async (e) => {
    // 입력창 안에서 텍스트 드래그 선택 중일 때만 제외하고 모든 영역을 커스텀 우클릭 메뉴로 통합
    e.preventDefault();
    const card = e.target.closest('[data-card-idx]');
    let item = null;
    let idx = -1;
    if (card) {
      idx = Number(card.getAttribute('data-card-idx') || 0);
      state.selectedIdx = idx;
      item = state.items[idx] || null;
      for (const c of document.querySelectorAll('[data-card-idx]')) {
        c.classList.toggle('selected', Number(c.getAttribute('data-card-idx')) === idx);
      }
      if (!state.idleBar && state.mode !== 'large') renderPreviewPane();
    }

    const rows = [];
    if (item) {
      if (item.file_path && item.kind === 'folder') {
        rows.push({ label: '📂  폴더 열기', badge: 'Enter', fn: () => triggerItemAction('open_file', idx) });
        rows.push({ label: '📁  상위 폴더에서 보기', badge: '', fn: () => triggerItemAction('open_folder', idx) });
        rows.push({ label: '🔗  폴더 경로 복사', badge: '', fn: () => postApi('/api/action', { action: 'copy_text', text: item.file_path }) });
        rows.push({ sep: true });
      } else if (item.remote_only && !item.file_path) {
        rows.push({ label: `📡  ${item.remote_device_name || '연결 기기'} 저장 파일`, cls: 'accent', badge: '', fn: () => showToast(`📡 ${item.remote_device_name || '연결 기기'}에 저장된 원격 파일입니다.`) });
        rows.push({ label: '📋  파일명·내용 복사', badge: '', fn: () => postApi('/api/action', { action: 'copy_text', text: item.raw_text || item.name }) });
        rows.push({ sep: true });
      } else if (item.file_path) {
        rows.push({ label: '▶   원본 파일 열기', badge: 'Enter', fn: () => triggerItemAction('open_file', idx) });
        rows.push({ label: '📁  폴더에서 위치 보기', badge: '', fn: () => triggerItemAction('open_folder', idx) });
        rows.push({ label: '📋  파일 복사 (카톡·메일 붙여넣기)', badge: '', fn: () => triggerItemAction('copy_file', idx) });
        rows.push({ label: '🔗  파일 경로 복사', badge: '', fn: () => postApi('/api/action', { action: 'copy_text', text: item.file_path }) });
        if (state.isInputContext) {
          rows.push({ label: '⏎   작업 중이던 커서에 바로 넣기', cls: 'accent', badge: '', fn: () => triggerItemAction('paste_to_cursor', idx) });
        }
        rows.push({ sep: true });
        if (item.kind === 'image') {
          rows.push({
            label: '📝  사진·표 글자 뽑기 (OCR)',
            cls: state.ocrAllowed ? 'accent' : 'disabled',
            badge: state.ocrAllowed ? '' : '(Pro)',
            fn: () => triggerItemAction('photo_ocr', idx),
          });
        } else if (item.kind === 'video') {
          rows.push({ label: '✨  영상 속 화면 글자 뽑기', cls: 'accent', badge: '', fn: () => openVideoOcrModal(item) });
          rows.push({ label: '🖼️  영상 대표 장면 복사', badge: '', fn: async () => { const r = await postApi('/api/action', { action: 'copy_video_frame', path: item.file_path }); showToast(r && r.ok ? '🖼️ 영상 장면 복사 완료!' : '⚠️ 복사 실패'); } });
        }
        if (item.is_archive) {
          rows.push({ label: '📦  1초 안전 압축 풀기 (한글보정)', cls: 'warn', badge: '', fn: () => triggerItemAction('smart_unzip', idx) });
        }
        rows.push({
          label: '🏷️  AI 파일명 정리 (귀신라벨링)',
          cls: state.labelerAllowed ? 'accent' : 'disabled',
          badge: state.labelerAllowed ? '' : '(Pro)',
          fn: () => triggerItemAction('ghost_labeler', idx),
        });
        rows.push({ sep: true });
      }
    } else {
      rows.push({ label: '📄  문서만 모아보기', badge: '', fn: () => { state.filter = 'doc'; runSearch(el.searchInput.value, { manualExpand: true }); } });
      rows.push({ label: '🖼️  사진만 모아보기', badge: '', fn: () => { state.filter = 'image'; runSearch(el.searchInput.value, { manualExpand: true }); } });
      rows.push({ label: '🎬  동영상만 모아보기', badge: '', fn: () => { state.filter = 'video'; runSearch(el.searchInput.value, { manualExpand: true }); } });
      rows.push({ label: '📁  폴더만 모아보기', badge: '', fn: () => { state.filter = 'folder'; runSearch(el.searchInput.value, { manualExpand: true }); } });
      rows.push({ sep: true });
    }

    const isLg = state.mode === 'large' || state.stage === 'large';
    rows.push({
      label: isLg ? '⤡   스플릿 작게 보기' : '⤢   갤러리 크게 보기',
      badge: '',
      fn: () => el.modeToggleBtn.click(),
    });
    rows.push({
      label: '🔌  제외된 USB·외장드라이브 초기화',
      badge: '',
      fn: async () => {
        await postApi('/api/action', { action: 'usb_reset' });
        showToast('🔌 제외된 USB·외장드라이브 기록을 초기화했습니다.');
        runSearch(el.searchInput.value, { keepSelection: true });
      },
    });
    rows.push({
      label: state.soundEnabled ? '🔇  효과음 끄기' : '🔊  효과음 켜기',
      badge: '',
      fn: async () => {
        const r = await postApi('/api/action', { action: 'toggle_sound' });
        if (r && typeof r.sound_enabled === 'boolean') {
          state.soundEnabled = r.sound_enabled;
          showToast(state.soundEnabled ? '🔊 효과음을 켰습니다.' : '🔇 효과음을 껐습니다.');
        }
      },
    });
    if (!item) {
      rows.push({ sep: true });
      rows.push({ label: '✕   귀신검색창 닫기', badge: 'Esc', fn: () => postApi('/api/action', { action: 'close' }) });
    }

    el.ctxMenu.innerHTML = rows
      .map((r, i) =>
        r.sep
          ? '<div class="ctx-sep"></div>'
          : `<button type="button" class="ctx-item ${r.cls || ''}" data-ctx-idx="${i}">
               <span>${escapeHtml(r.label)}</span>
               ${r.badge ? `<span class="ctx-badge">${escapeHtml(r.badge)}</span>` : ''}
             </button>`
      )
      .join('');

    for (const btn of el.ctxMenu.querySelectorAll('[data-ctx-idx]')) {
      btn.onclick = async (ev) => {
        ev.stopPropagation();
        const r = rows[Number(btn.getAttribute('data-ctx-idx'))];
        await closeCtxMenu();
        if (r && r.fn) r.fn();
      };
    }

    // 1줄 슬림 바 상태에서 우클릭 시 메뉴가 잘리지 않게 창 높이 일시 확장
    if (window.innerHeight < 310) {
      state.tempExpandedForMenu = true;
      await postApi('/api/action', { action: 'temp_expand_for_menu', need_height: 320 });
    }

    el.ctxMenu.classList.add('open');
    const mw = el.ctxMenu.offsetWidth || 248;
    const mh = el.ctxMenu.offsetHeight || 260;
    const maxW = Math.max(mw + 12, window.innerWidth);
    const maxH = Math.max(mh + 12, state.tempExpandedForMenu ? 320 : window.innerHeight);
    const left = Math.max(6, Math.min(e.clientX, maxW - mw - 8));
    const top = Math.max(6, Math.min(e.clientY, maxH - mh - 8));
    el.ctxMenu.style.left = `${left}px`;
    el.ctxMenu.style.top = `${top}px`;
  });

  // ── 8방향 리사이즈 & 상단 헤더 드래그 이동 ──
  for (const rz of document.querySelectorAll('.rz-zone')) {
    rz.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      closeCtxMenu();
      const edge = rz.getAttribute('data-edge') || 'se';
      postApi('/api/win-resize-start', { edge });
    });
  }

  el.topHeader.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.search-capsule, .win-actions, button, input')) return;
    e.preventDefault();
    closeCtxMenu();
    postApi('/api/win-drag-start', {});
  });

  // ── 키보드 쾌속 네비게이션 ──
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (el.ctxMenu.classList.contains('open')) {
        e.preventDefault();
        closeCtxMenu();
        return;
      }
      if (el.modalBackdrop.classList.contains('open')) {
        e.preventDefault();
        closeModal();
        return;
      }
      e.preventDefault();
      postApi('/api/action', { action: 'close' });
      return;
    }

    if (el.modalBackdrop.classList.contains('open')) return;

    if (e.key === 'ArrowDown') {
      if (state.idleBar) {
        runSearch(el.searchInput.value, { manualExpand: true });
        return;
      }
      if (state.items.length > 0) {
        e.preventDefault();
        state.selectedIdx = (state.selectedIdx + 1) % state.items.length;
        syncSelectionScroll();
      }
    } else if (e.key === 'ArrowUp') {
      if (!state.idleBar && state.items.length > 0) {
        e.preventDefault();
        state.selectedIdx = (state.selectedIdx - 1 + state.items.length) % state.items.length;
        syncSelectionScroll();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const q = el.searchInput.value.trim();
      if (state.idleBar) {
        runSearch(q, { commitRecent: Boolean(q), manualExpand: true });
        return;
      }
      if (state.items[state.selectedIdx]) {
        if (q.length >= 2) postApi('/api/action', { action: 'recent_push', query: q });
        triggerItemAction('open_file', state.selectedIdx);
      } else {
        runSearch(q, { commitRecent: Boolean(q), manualExpand: true });
      }
    }
  });

  function syncSelectionScroll() {
    for (const c of document.querySelectorAll('[data-card-idx]')) {
      const active = Number(c.getAttribute('data-card-idx')) === state.selectedIdx;
      c.classList.toggle('selected', active);
      if (active) c.scrollIntoView({ block: 'nearest' });
    }
    if (state.mode !== 'large' && state.stage !== 'large') {
      renderPreviewPane();
    }
  }

  // ── 네이티브 데몬으로부터 소환(Ctrl+0 / 웹 버튼) 시 무깜빡임 0.005초 상태 주입 ──
  window.__ghostiOnSummon = (payload) => {
    closeModal();
    el.ctxMenu.classList.remove('open');
    state.tempExpandedForMenu = false;
    const initQ = String((payload && payload.query) || '');
    const initStage = String((payload && payload.stage) || 'small');
    state.filter = 'all';
    state.drive = 'ALL';
    state.mode = (initStage === 'large' || initStage === 'gallery') ? 'large' : (payload && payload.saved_mode === 'large' ? 'large' : 'compact');
    el.searchInput.value = initQ;
    el.clearBtn.classList.toggle('visible', initQ.length > 0);
    runSearch(initQ, {
      commitRecent: Boolean(initQ.trim()),
      manualExpand: initStage === 'medium' || initStage === 'large' || Boolean(payload && payload.has_pinned),
    });
    setTimeout(() => {
      el.searchInput.focus();
      if (initQ) el.searchInput.select();
    }, 15);
  };

  window.__ghostiFocusSearchInput = () => {
    el.searchInput.focus();
  };

  // 최초 마운트 시 초기 상태 조회
  runSearch(params.get('q') || '');
  setTimeout(() => el.searchInput.focus(), 30);
})();
</script>
</body>
</html>
"""
