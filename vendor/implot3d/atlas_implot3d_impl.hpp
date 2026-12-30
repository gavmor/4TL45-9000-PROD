#pragma once

// Vendored ImPlot3D (MIT, brenocq/implot3d) + 4TL45-9000 CRT 3D Hologram Bridge.
// Included inside atlas.implot3d under #ifdef __COSMOPOLITAN__ so cosmoc++ compiles
// ImPlot3D cleanly in a single TU alongside kit-0.4.12's Dear ImGui 1.91.5.

#ifndef IMGUI_DEFINE_MATH_OPERATORS
#define IMGUI_DEFINE_MATH_OPERATORS
#endif

#include <cmath>
#include <cstdio>
#include <string>
#include <vector>

#include "imgui.h"
#include "imgui_internal.h"
#include "implot3d.h"
#include "implot3d_internal.h"
#include "implot3d.cpp"
#include "implot3d_items.cpp"
#include "implot3d_meshes.cpp"

namespace atlas_3d {

struct ZoneBox3D {
  double x1, y1, x2, y2, z_top;
  bool revealed;
  std::string name;
};

struct Token3D {
  double x, y;
  int kind; // 0=crew, 1=npc, 2=monster, 3=door, 4=prop
  bool hidden;
  std::string label;
};

static std::vector<ZoneBox3D> g_zones;
static std::vector<Token3D> g_tokens;
static int g_last_cam_preset = -1;
static int g_last_mode = -1;

inline void ensure_context() {
  if (!ImPlot3D::GetCurrentContext()) {
    ImPlot3D::CreateContext();
  }
}

inline void reset_deck_buffers() {
  g_zones.clear();
  g_tokens.clear();
}

inline void push_zone_box(double x1, double y1, double x2, double y2,
                          double z_top, bool revealed, std::string const &name) {
  g_zones.push_back(ZoneBox3D{x1, y1, x2, y2, z_top, revealed, name});
}

inline void push_token_3d(double x, double y, int kind, bool hidden,
                          std::string const &label) {
  g_tokens.push_back(Token3D{x, y, kind, hidden, label});
}

inline void push_night_watch_style() {
  ImPlot3D::PushStyleColor(ImPlot3DCol_FrameBg,       ImVec4(0.055f, 0.086f, 0.122f, 1.00f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_PlotBg,        ImVec4(0.039f, 0.063f, 0.090f, 1.00f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_PlotBorder,    ImVec4(0.240f, 0.335f, 0.430f, 0.90f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_TitleText,     ImVec4(0.933f, 0.945f, 0.957f, 1.00f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_InlayText,     ImVec4(0.933f, 0.945f, 0.957f, 1.00f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_AxisGrid,      ImVec4(0.320f, 0.450f, 0.580f, 0.30f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_AxisTick,      ImVec4(0.580f, 0.737f, 0.890f, 0.80f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_AxisText,      ImVec4(0.580f, 0.737f, 0.890f, 0.95f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_AxisBg,        ImVec4(0.082f, 0.125f, 0.169f, 0.85f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_AxisBgHovered, ImVec4(0.140f, 0.215f, 0.295f, 0.95f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_LegendBg,      ImVec4(0.075f, 0.114f, 0.157f, 0.92f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_LegendBorder,  ImVec4(0.240f, 0.335f, 0.430f, 0.90f));
  ImPlot3D::PushStyleColor(ImPlot3DCol_LegendText,    ImVec4(0.933f, 0.945f, 0.957f, 1.00f));
}

inline void pop_night_watch_style() {
  ImPlot3D::PopStyleColor(13);
}

inline void apply_camera_preset(int mode, int cam_preset) {
  // cam_preset: 0=ISO 35, 1=TOP-DOWN, 2=LOW ANGLE, 3=ORBIT SPIN
  bool changed = (cam_preset != g_last_cam_preset) || (mode != g_last_mode);
  if (cam_preset == 3) {
    double az = -55.0 + std::fmod(ImGui::GetTime() * 18.0, 360.0);
    ImPlot3D::SetupBoxRotation(28.0, az, false, ImPlot3DCond_Always);
  } else {
    double elev = 34.0;
    double azim = -52.0;
    if (cam_preset == 1) { elev = 76.0; azim = -90.0; }
    else if (cam_preset == 2) { elev = 14.0; azim = -38.0; }
    ImPlot3D::SetupBoxRotation(elev, azim, false,
                               changed ? ImPlot3DCond_Always : ImPlot3DCond_Once);
  }
  g_last_cam_preset = cam_preset;
  g_last_mode = mode;
}

inline void append_quad(std::vector<double> &xs, std::vector<double> &ys, std::vector<double> &zs,
                        double x0, double y0, double z0,
                        double x1, double y1, double z1,
                        double x2, double y2, double z2,
                        double x3, double y3, double z3) {
  xs.push_back(x0); ys.push_back(y0); zs.push_back(z0);
  xs.push_back(x1); ys.push_back(y1); zs.push_back(z1);
  xs.push_back(x2); ys.push_back(y2); zs.push_back(z2);
  xs.push_back(x3); ys.push_back(y3); zs.push_back(z3);
}

inline void append_seg(std::vector<double> &xs, std::vector<double> &ys, std::vector<double> &zs,
                       double x0, double y0, double z0,
                       double x1, double y1, double z1) {
  xs.push_back(x0); ys.push_back(y0); zs.push_back(z0);
  xs.push_back(x1); ys.push_back(y1); zs.push_back(z1);
}

inline void render_deckplan_3d(std::string const &title, double map_w, double map_h,
                               bool fow, int cam_preset, double w, double h) {
  ensure_context();
  push_night_watch_style();

  double mw = (map_w > 1.0) ? (map_w / 32.0) : 44.0;
  double mh = (map_h > 1.0) ? (map_h / 32.0) : 23.0;

  if (ImPlot3D::BeginPlot(title.c_str(), ImVec2((float)w, (float)h), ImPlot3DFlags_None)) {
    ImPlot3D::SetupAxes("DECK X (m)", "DECK Y (m)", "ELEV Z (m)");
    ImPlot3D::SetupAxesLimits(0.0, mw, 0.0, mh, 0.0, 6.0, ImPlot3DCond_Once);
    ImPlot3D::SetupBoxScale(1.65, 1.0, 0.45);
    apply_camera_preset(0, cam_preset);
    ImPlot3D::SetupLegend(ImPlot3DLocation_NorthEast);

    std::vector<double> rev_qx, rev_qy, rev_qz;
    std::vector<double> rev_wx, rev_wy, rev_wz;
    std::vector<double> hid_lx, hid_ly, hid_lz;

    for (auto const &z : g_zones) {
      if (fow && !z.revealed) continue;
      double x1 = z.x1 / 32.0;
      double x2 = z.x2 / 32.0;
      // Flip Y so north rooms appear at top-back of deckplan
      double y1 = mh - (z.y2 / 32.0);
      double y2 = mh - (z.y1 / 32.0);
      double zt = z.z_top;

      if (z.revealed) {
        // Floor plate
        append_quad(rev_qx, rev_qy, rev_qz,
                    x1, y1, 0.05,  x2, y1, 0.05,  x2, y2, 0.05,  x1, y2, 0.05);
        // 4 translucent bulkhead walls
        append_quad(rev_wx, rev_wy, rev_wz, x1, y1, 0.05, x2, y1, 0.05, x2, y1, zt, x1, y1, zt);
        append_quad(rev_wx, rev_wy, rev_wz, x2, y1, 0.05, x2, y2, 0.05, x2, y2, zt, x2, y1, zt);
        append_quad(rev_wx, rev_wy, rev_wz, x2, y2, 0.05, x1, y2, 0.05, x1, y2, zt, x2, y2, zt);
        append_quad(rev_wx, rev_wy, rev_wz, x1, y2, 0.05, x1, y1, 0.05, x1, y1, zt, x1, y2, zt);
      } else {
        // Hidden FoW wireframe hull
        append_seg(hid_lx, hid_ly, hid_lz, x1, y1, 0.05, x2, y1, 0.05);
        append_seg(hid_lx, hid_ly, hid_lz, x2, y1, 0.05, x2, y2, 0.05);
        append_seg(hid_lx, hid_ly, hid_lz, x2, y2, 0.05, x1, y2, 0.05);
        append_seg(hid_lx, hid_ly, hid_lz, x1, y2, 0.05, x1, y1, 0.05);
        append_seg(hid_lx, hid_ly, hid_lz, x1, y1, zt,   x2, y1, zt);
        append_seg(hid_lx, hid_ly, hid_lz, x2, y1, zt,   x2, y2, zt);
        append_seg(hid_lx, hid_ly, hid_lz, x2, y2, zt,   x1, y2, zt);
        append_seg(hid_lx, hid_ly, hid_lz, x1, y2, zt,   x1, y1, zt);
        append_seg(hid_lx, hid_ly, hid_lz, x1, y1, 0.05, x1, y1, zt);
        append_seg(hid_lx, hid_ly, hid_lz, x2, y1, 0.05, x2, y1, zt);
        append_seg(hid_lx, hid_ly, hid_lz, x2, y2, 0.05, x2, y2, zt);
        append_seg(hid_lx, hid_ly, hid_lz, x1, y2, 0.05, x1, y2, zt);
      }
    }

    if (!rev_qx.empty()) {
      ImPlot3DSpec fl_spec;
      fl_spec.FillColor = ImVec4(0.32f, 0.56f, 0.78f, 0.24f);
      fl_spec.LineColor = ImVec4(0.58f, 0.74f, 0.89f, 0.85f);
      fl_spec.LineWeight = 1.6f;
      ImPlot3D::PlotQuad("REVEALED DECK", rev_qx.data(), rev_qy.data(), rev_qz.data(),
                         (int)rev_qx.size(), fl_spec);
    }

    if (!rev_wx.empty()) {
      ImPlot3DSpec wl_spec;
      wl_spec.FillColor = ImVec4(0.45f, 0.70f, 0.92f, 0.14f);
      wl_spec.LineColor = ImVec4(0.58f, 0.74f, 0.89f, 0.95f);
      wl_spec.LineWeight = 1.8f;
      ImPlot3D::PlotQuad("BULKHEADS", rev_wx.data(), rev_wy.data(), rev_wz.data(),
                         (int)rev_wx.size(), wl_spec);
    }

    if (!hid_lx.empty()) {
      ImPlot3DSpec hl_spec;
      hl_spec.LineColor = ImVec4(0.48f, 0.58f, 0.68f, 0.42f);
      hl_spec.LineWeight = 1.0f;
      hl_spec.Flags = ImPlot3DLineFlags_Segments;
      ImPlot3D::PlotLine("FOGGED HULL", hid_lx.data(), hid_ly.data(), hid_lz.data(),
                         (int)hid_lx.size(), hl_spec);
    }

    // Tokens: crew, doors, threats, props
    std::vector<double> cx, cy, cz, cstem_x, cstem_y, cstem_z;
    std::vector<double> dx, dy, dz;
    std::vector<double> mx, my, mz, mstem_x, mstem_y, mstem_z;
    double first_crew_x = -1.0, first_crew_y = -1.0;

    for (auto const &t : g_tokens) {
      if (fow && t.hidden) continue;
      double tx = t.x / 32.0;
      double ty = mh - (t.y / 32.0);
      if (t.kind == 0) {
        if (first_crew_x < 0.0) { first_crew_x = tx; first_crew_y = ty; }
        cx.push_back(tx); cy.push_back(ty); cz.push_back(2.6);
        append_seg(cstem_x, cstem_y, cstem_z, tx, ty, 0.05, tx, ty, 2.6);
      } else if (t.kind == 2) {
        mx.push_back(tx); my.push_back(ty); mz.push_back(2.9);
        append_seg(mstem_x, mstem_y, mstem_z, tx, ty, 0.05, tx, ty, 2.9);
      } else if (t.kind == 3) {
        dx.push_back(tx); dy.push_back(ty); dz.push_back(1.2);
      }
    }

    // Motion tracker range ring (Close 6m) around primary crew member
    if (first_crew_x >= 0.0) {
      const int RN = 48;
      double rx[RN], ry[RN], rz[RN];
      for (int i = 0; i < RN; ++i) {
        double a = (2.0 * 3.14159265358979 * i) / (RN - 1);
        rx[i] = first_crew_x + 5.5 * std::cos(a);
        ry[i] = first_crew_y + 5.5 * std::sin(a);
        rz[i] = 0.25;
      }
      ImPlot3DSpec ring_spec;
      ring_spec.LineColor = ImVec4(0.45f, 0.86f, 0.62f, 0.75f);
      ring_spec.LineWeight = 1.6f;
      ImPlot3D::PlotLine("MOTION TRACKER", rx, ry, rz, RN, ring_spec);
    }

    if (!cstem_x.empty()) {
      ImPlot3DSpec st_spec;
      st_spec.LineColor = ImVec4(0.45f, 0.86f, 0.62f, 0.70f);
      st_spec.LineWeight = 1.5f;
      st_spec.Flags = ImPlot3DLineFlags_Segments | ImPlot3DLineFlags_NoLegend;
      ImPlot3D::PlotLine("##crew-stems", cstem_x.data(), cstem_y.data(), cstem_z.data(),
                         (int)cstem_x.size(), st_spec);
    }
    if (!cx.empty()) {
      ImPlot3DSpec cs_spec;
      cs_spec.Marker = ImPlot3DMarker_Circle;
      cs_spec.MarkerSize = 7.0f;
      cs_spec.MarkerFillColor = ImVec4(0.45f, 0.86f, 0.62f, 1.0f);
      cs_spec.MarkerLineColor = ImVec4(0.93f, 0.96f, 0.95f, 1.0f);
      ImPlot3D::PlotScatter("CREW TRANSPONDERS", cx.data(), cy.data(), cz.data(),
                            (int)cx.size(), cs_spec);
    }
    if (!dx.empty()) {
      ImPlot3DSpec ds_spec;
      ds_spec.Marker = ImPlot3DMarker_Square;
      ds_spec.MarkerSize = 4.5f;
      ds_spec.MarkerFillColor = ImVec4(0.95f, 0.78f, 0.36f, 0.90f);
      ds_spec.MarkerLineColor = ImVec4(0.95f, 0.88f, 0.62f, 1.0f);
      ImPlot3D::PlotScatter("BULKHEAD DOORS", dx.data(), dy.data(), dz.data(),
                            (int)dx.size(), ds_spec);
    }
    if (!mstem_x.empty()) {
      ImPlot3DSpec ms_line;
      ms_line.LineColor = ImVec4(0.94f, 0.44f, 0.41f, 0.80f);
      ms_line.LineWeight = 1.8f;
      ms_line.Flags = ImPlot3DLineFlags_Segments | ImPlot3DLineFlags_NoLegend;
      ImPlot3D::PlotLine("##threat-stems", mstem_x.data(), mstem_y.data(), mstem_z.data(),
                         (int)mstem_x.size(), ms_line);
    }
    if (!mx.empty()) {
      ImPlot3DSpec ms_spec;
      ms_spec.Marker = ImPlot3DMarker_Diamond;
      ms_spec.MarkerSize = 8.5f;
      ms_spec.MarkerFillColor = ImVec4(0.94f, 0.44f, 0.41f, 1.0f);
      ms_spec.MarkerLineColor = ImVec4(1.00f, 0.82f, 0.78f, 1.0f);
      ImPlot3D::PlotScatter("UNKNOWN CONTACT", mx.data(), my.data(), mz.data(),
                            (int)mx.size(), ms_spec);
    }

    // Floating 3D labels: room names at floor edge, crew/threat callsigns cleanly above stems
    for (auto const &z : g_zones) {
      if (z.revealed && !z.name.empty()) {
        double zcx = (z.x1 + 0.35 * (z.x2 - z.x1)) / 32.0;
        double zcy = mh - ((z.y1 + 0.25 * (z.y2 - z.y1)) / 32.0);
        ImPlot3D::PlotText(z.name.c_str(), zcx, zcy, 0.35);
      }
    }
    for (auto const &t : g_tokens) {
      if (fow && t.hidden) continue;
      if ((t.kind == 0 || t.kind == 2) && !t.label.empty()) {
        double tx = t.x / 32.0;
        double ty = mh - (t.y / 32.0);
        ImPlot3D::PlotText(t.label.c_str(), tx, ty, (t.kind == 2) ? 4.3 : 4.2);
      }
    }

    ImPlot3D::EndPlot();
  }
  pop_night_watch_style();
}

inline void render_starmap_3d(std::string const &title, int cam_preset, double w, double h) {
  ensure_context();
  push_night_watch_style();

  if (ImPlot3D::BeginPlot(title.c_str(), ImVec2((float)w, (float)h), ImPlot3DFlags_None)) {
    ImPlot3D::SetupAxes("SECTOR X (LY)", "SECTOR Y (LY)", "GALACTIC Z (LY)");
    ImPlot3D::SetupAxesLimits(-10.0, 10.0, -10.0, 10.0, -6.0, 6.0, ImPlot3DCond_Once);
    apply_camera_preset(1, cam_preset);
    ImPlot3D::SetupLegend(ImPlot3DLocation_NorthEast);

    // 1. Gravity well potential surface
    const int N = 24;
    static double sx[N * N], sy[N * N], sz[N * N];
    for (int i = 0; i < N; ++i) {
      double x = -9.0 + 18.0 * i / (N - 1);
      for (int j = 0; j < N; ++j) {
        double y = -9.0 + 18.0 * j / (N - 1);
        double r1 = std::sqrt((x + 2.5) * (x + 2.5) + (y + 1.5) * (y + 1.5) + 2.2);
        double r2 = std::sqrt((x - 4.5) * (x - 4.5) + (y - 3.0) * (y - 3.0) + 3.0);
        sx[i * N + j] = x;
        sy[i * N + j] = y;
        sz[i * N + j] = -2.2 - (4.8 / r1) - (3.4 / r2);
      }
    }
    ImPlot3D::PushColormap(ImPlot3DColormap_Deep);
    ImPlot3DSpec surf_spec;
    surf_spec.FillAlpha = 0.28f;
    surf_spec.LineColor = ImVec4(0.36f, 0.56f, 0.78f, 0.38f);
    surf_spec.LineWeight = 0.9f;
    ImPlot3D::PlotSurface("GRAVITY WELL", sx, sy, sz, N, N, -5.8, -2.2, surf_spec);
    ImPlot3D::PopColormap();

    // 2. Hyperspace jump trajectory spline
    const int TN = 80;
    double tx[TN], ty[TN], tz[TN];
    for (int i = 0; i < TN; ++i) {
      double u = (double)i / (TN - 1);
      double ang = u * 3.14159265358979 * 1.45 - 0.6;
      tx[i] = -7.0 + 14.5 * u + 1.4 * std::sin(ang * 2.0);
      ty[i] = -5.5 + 11.2 * u - 1.8 * std::cos(ang);
      tz[i] = 1.6 * std::sin(u * 3.14159265358979) + 0.9 * std::cos(u * 5.0);
    }
    ImPlot3DSpec tr_spec;
    tr_spec.LineColor = ImVec4(0.58f, 0.78f, 0.96f, 0.98f);
    tr_spec.LineWeight = 2.6f;
    ImPlot3D::PlotLine("JUMP VECTOR", tx, ty, tz, TN, tr_spec);

    // 3. Sector beacons (well-separated labels)
    double bx[5] = {-7.2, -2.8, 1.8, 5.2, 7.8};
    double by[5] = {-5.8, -2.2, 1.4, 3.8, 6.2};
    double bz[5] = { 0.9,  1.8, 2.3, 1.4, 0.6};
    double lz[5] = { 1.9,  3.2, 3.6, 2.7, 1.8};
    const char *blbls[5] = {
      "RELAY-09",
      "KESTREL DRIFT",
      "KARPOV STATION",
      "CORVETTE",
      "TETHYS OUTPOST"
    };
    ImPlot3DSpec b_spec;
    b_spec.Marker = ImPlot3DMarker_Diamond;
    b_spec.MarkerSize = 7.5f;
    b_spec.MarkerFillColor = ImVec4(0.45f, 0.86f, 0.62f, 1.0f);
    b_spec.MarkerLineColor = ImVec4(0.95f, 0.97f, 0.98f, 1.0f);
    ImPlot3D::PlotScatter("SECTOR BEACONS", bx, by, bz, 5, b_spec);

    // Drop lines from beacons to gravity well
    std::vector<double> dlx, dly, dlz;
    for (int i = 0; i < 5; ++i) {
      append_seg(dlx, dly, dlz, bx[i], by[i], -3.2, bx[i], by[i], bz[i]);
      ImPlot3D::PlotText(blbls[i], bx[i], by[i], lz[i]);
    }
    ImPlot3DSpec dl_spec;
    dl_spec.LineColor = ImVec4(0.58f, 0.74f, 0.89f, 0.55f);
    dl_spec.LineWeight = 1.2f;
    dl_spec.Flags = ImPlot3DLineFlags_Segments | ImPlot3DLineFlags_NoLegend;
    ImPlot3D::PlotLine("##beacon-stems", dlx.data(), dly.data(), dlz.data(), (int)dlx.size(), dl_spec);

    // 4. Distress beacon anomaly
    double ax[1] = {5.5}, ay[1] = {-5.5}, az[1] = {2.4};
    ImPlot3DSpec a_spec;
    a_spec.Marker = ImPlot3DMarker_Asterisk;
    a_spec.MarkerSize = 9.0f;
    a_spec.MarkerLineColor = ImVec4(0.94f, 0.44f, 0.41f, 1.0f);
    ImPlot3D::PlotScatter("DISTRESS SIGNAL", ax, ay, az, 1, a_spec);
    ImPlot3D::PlotText("UNKNOWN SIGNAL", 5.5, -5.5, 3.6);

    ImPlot3D::EndPlot();
  }
  pop_night_watch_style();
}

inline void render_reactor_3d(std::string const &title, double o2_pct, double temp_c,
                              double pressure_kpa, int power_mode, int cam_preset,
                              double w, double h) {
  ensure_context();
  push_night_watch_style();

  if (ImPlot3D::BeginPlot(title.c_str(), ImVec2((float)w, (float)h), ImPlot3DFlags_None)) {
    ImPlot3D::SetupAxes("CORE X (m)", "CORE Y (m)", "FLUX / TEMP (K)");
    ImPlot3D::SetupAxesLimits(-4.0, 4.0, -4.0, 4.0, 0.0, 130.0, ImPlot3DCond_Once);
    apply_camera_preset(2, cam_preset);
    ImPlot3D::SetupLegend(ImPlot3DLocation_NorthEast);

    const int N = 28;
    static double rx[N * N], ry[N * N], rz[N * N];
    double base_t = 22.0 + std::max(0.0, temp_c * 0.6);
    double spike = (power_mode == 2) ? 20.0 : (power_mode == 1 ? 65.0 : 86.0);
    double ripple = 6.0 + (100.0 - std::min(100.0, std::max(0.0, o2_pct))) * 0.12;
    double phase = (pressure_kpa > 1.0) ? (pressure_kpa * 0.01) : 1.0;

    for (int i = 0; i < N; ++i) {
      double x = -4.0 + 8.0 * i / (N - 1);
      for (int j = 0; j < N; ++j) {
        double y = -4.0 + 8.0 * j / (N - 1);
        double d1 = (x - 0.8) * (x - 0.8) + (y + 0.5) * (y + 0.5);
        double d2 = (x + 1.9) * (x + 1.9) + (y - 1.4) * (y - 1.4);
        double val = base_t
                   + spike * std::exp(-d1 * 0.55)
                   + (spike * 0.48) * std::exp(-d2 * 0.70)
                   + ripple * std::sin(x * 1.4 + phase) * std::cos(y * 1.4);
        rx[i * N + j] = x;
        ry[i * N + j] = y;
        rz[i * N + j] = std::max(2.0, std::min(118.0, val));
      }
    }

    ImPlot3D::PushColormap(ImPlot3DColormap_Plasma);
    ImPlot3DSpec surf_spec;
    surf_spec.FillAlpha = 0.84f;
    surf_spec.LineColor = ImVec4(0.12f, 0.18f, 0.24f, 0.45f);
    surf_spec.LineWeight = 0.8f;
    ImPlot3D::PlotSurface("REACTOR 2 THERMAL", rx, ry, rz, N, N, 15.0, 115.0, surf_spec);
    ImPlot3D::PopColormap();

    // Critical threshold ring at z = 95 K
    const int RN = 40;
    double cx[RN], cy[RN], cz[RN];
    for (int i = 0; i < RN; ++i) {
      double a = (2.0 * 3.14159265358979 * i) / (RN - 1);
      cx[i] = 0.8 + 1.25 * std::cos(a);
      cy[i] = -0.5 + 1.25 * std::sin(a);
      cz[i] = 95.0;
    }
    ImPlot3DSpec th_spec;
    th_spec.LineColor = ImVec4(0.94f, 0.44f, 0.41f, 0.95f);
    th_spec.LineWeight = 2.2f;
    ImPlot3D::PlotLine("SCRAM THRESHOLD", cx, cy, cz, RN, th_spec);

    ImPlot3D::PlotText("REACTOR TWO CYCLING", 0.8, -0.5, 126.0);
    ImPlot3D::PlotText("AUX COOLANT", -2.5, 2.2, 82.0);

    ImPlot3D::EndPlot();
  }
  pop_night_watch_style();
}

} // namespace atlas_3d
