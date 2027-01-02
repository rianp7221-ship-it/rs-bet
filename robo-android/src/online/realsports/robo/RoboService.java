package online.realsports.robo;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.app.KeyguardManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.graphics.PixelFormat;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.text.Normalizer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Robô que paga, no app da Efí, os saques da fila automática (edge function robo-saque).
 * Regra de ouro: só responde ok=1 depois de ver "Pix enviado" com o valor certo na tela.
 * Qualquer dúvida responde ok=0, o site pausa o robô e avisa no WhatsApp para conferir no extrato.
 */
public class RoboService extends AccessibilityService {
  static volatile RoboService inst;
  static volatile String status = "Iniciando";
  static final LinkedList<String> log = new LinkedList<>();

  private static final Pattern ERRO = Pattern.compile(
      "não foi possível|nao foi possivel|\\berro\\b|inválid|invalid|expirad|insuficiente|incorret|tente novamente|\\bfalha|bloquead|excedid",
      Pattern.CASE_INSENSITIVE);
  private static final Pattern E2E = Pattern.compile("E\\d{20}[A-Za-z0-9]{11}");

  private volatile boolean alive;
  private PowerManager.WakeLock wake;
  private View tela;
  private final Handler ui = new Handler(Looper.getMainLooper());

  /** Janela invisível com FLAG_KEEP_SCREEN_ON: a tela não apaga nem bloqueia enquanto o robô está ligado. */
  private void manterTela(boolean ligar) {
    if (ligar) { if (!wake.isHeld()) wake.acquire(); } else if (wake.isHeld()) wake.release();
    ui.post(() -> {
      WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
      try {
        if (ligar && tela == null) {
          WindowManager.LayoutParams lp = new WindowManager.LayoutParams(1, 1,
              WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
              WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                  | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
              PixelFormat.TRANSLUCENT);
          View v = new View(this);
          wm.addView(v, lp);
          tela = v;
        } else if (!ligar && tela != null) {
          wm.removeView(tela);
          tela = null;
        }
      } catch (Exception e) {
        add("Não consegui manter a tela acesa: " + e.getMessage());
      }
    });
  }

  static class Falha extends Exception {
    Falha(String m) { super(m); }
  }

  @Override protected void onServiceConnected() {
    inst = this;
    alive = true;
    wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(
        PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "robo:tela");
    new Thread(this::loop, "robo").start();
    add("Acessibilidade ligada");
  }

  @Override public boolean onUnbind(Intent i) {
    alive = false;
    inst = null;
    if (wake != null) manterTela(false);
    return super.onUnbind(i);
  }

  @Override public void onAccessibilityEvent(AccessibilityEvent e) {}
  @Override public void onInterrupt() {}

  SharedPreferences prefs() { return getSharedPreferences("robo", MODE_PRIVATE); }

  static void add(String s) {
    String l = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date()) + "  " + s;
    synchronized (log) {
      log.addFirst(l);
      while (log.size() > 60) log.removeLast();
    }
  }

  private void setStatus(String s) {
    if (!s.equals(status)) add(s);
    status = s;
  }

  private static void sleep(long ms) {
    try { Thread.sleep(ms); } catch (InterruptedException ignored) {}
  }

  // ---------------------------------------------------------------- loop principal

  private void loop() {
    while (alive) {
      try {
        SharedPreferences p = prefs();
        String pend = p.getString("job", null);
        if (pend != null) {
          // o app parou no meio de um pagamento: reporta o que se sabe
          JSONObject j = new JSONObject(pend);
          String res = j.optString("resultado", "");
          boolean ok = res.startsWith("OK:");
          String info = res.isEmpty() ? "Robô reiniciou no meio do pagamento: confira no extrato" : res.substring(3);
          if (j.getLong("id") > 0 && !reportar(j.getLong("id"), ok, info)) continue;
          p.edit().remove("job").commit();
          continue;
        }
        boolean ligado = p.getBoolean("ligado", false);
        String teste = p.getString("teste", null);
        if (!ligado && teste == null) {
          manterTela(false);
          setStatus("Desligado");
          sleep(2000);
          continue;
        }
        manterTela(true);
        if (p.getString("senha", "").isEmpty()) { setStatus("Falta a senha da Efí"); sleep(3000); continue; }
        if (((KeyguardManager) getSystemService(KEYGUARD_SERVICE)).isKeyguardLocked()) {
          setStatus("Tela bloqueada: tire o bloqueio de tela do celular");
          sleep(5000);
          continue;
        }

        JSONObject job;
        if (teste != null) {
          p.edit().remove("teste").commit();
          job = new JSONObject().put("id", -1).put("valor", "0.01").put("chave", teste)
              .put("codigo", Pix.brcode(teste, 0.01, "TESTE ROBO"));
          add("Teste: R$ 0,01 para o CPF " + teste);
        } else {
          job = buscar();
          if (job.optLong("id") <= 0) {
            setStatus("Sem saque na fila. Conferindo de novo a cada 20 s");
            sleep(20000);
            continue;
          }
          add("Saque #" + job.getLong("id") + ": R$ " + job.getString("valor") + " para " + job.optString("nome"));
        }
        p.edit().putString("job", job.toString()).commit();

        String res;
        try {
          res = "OK:" + pagar(job);
        } catch (Falha f) {
          res = "ER:" + f.getMessage();
        }
        job.put("resultado", res);
        p.edit().putString("job", job.toString()).commit();
        boolean ok = res.startsWith("OK:");
        add((ok ? "PAGO " : "FALHOU ") + res.substring(3));
        long id = job.getLong("id");
        if (id > 0 && !reportar(id, ok, res.substring(3))) continue;
        p.edit().remove("job").commit();
        voltarInicio();
        if (!ok) {
          setStatus("Falhou: o site pausou o robô. Confira no extrato e despause no admin");
          sleep(20000);
        }
      } catch (Exception e) {
        setStatus("Erro: " + e.getMessage());
        sleep(15000);
      }
    }
  }

  // ---------------------------------------------------------------- site

  private String http(String method, String query) throws Exception {
    HttpURLConnection c = (HttpURLConnection) new URL(Config.URL + "?t=" + Config.TOKEN + query).openConnection();
    c.setRequestMethod(method);
    c.setConnectTimeout(15000);
    c.setReadTimeout(20000);
    int code = c.getResponseCode();
    InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
    ByteArrayOutputStream b = new ByteArrayOutputStream();
    byte[] buf = new byte[4096];
    int n;
    while (in != null && (n = in.read(buf)) > 0) b.write(buf, 0, n);
    String body = b.toString("UTF-8");
    if (code != 200) throw new Exception("site respondeu " + code + " " + body);
    return body;
  }

  private JSONObject buscar() throws Exception {
    return new JSONObject(http("GET", ""));
  }

  /** Tenta até o site responder: o site só aceita o resultado uma vez (saque em "sending"). */
  private boolean reportar(long id, boolean ok, String info) {
    for (int i = 0; alive; i++) {
      try {
        String r = http("POST", "&id=" + id + "&ok=" + (ok ? 1 : 0) + "&info=" + URLEncoder.encode(info, "UTF-8"));
        add("Site: " + r);
        return true;
      } catch (Exception e) {
        setStatus("Sem internet para avisar o site do saque #" + id + ". Tentando de novo");
        sleep(10000);
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- Efí

  private String efiPkg() {
    String pk = prefs().getString("pkg", "");
    if (!pk.isEmpty()) return pk;
    PackageManager pm = getPackageManager();
    Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
    for (ResolveInfo r : pm.queryIntentActivities(i, 0)) {
      String label = norm(String.valueOf(r.loadLabel(pm)));
      String pn = r.activityInfo.packageName;
      if (label.equals("efi") || label.startsWith("efi ") || pn.contains("gerencianet") || pn.contains(".efi")) {
        prefs().edit().putString("pkg", pn).apply();
        return pn;
      }
    }
    return "";
  }

  private void abrirEfi() throws Falha {
    String pk = efiPkg();
    if (pk.isEmpty()) throw new Falha("não achei o app da Efí neste celular");
    Intent i = getPackageManager().getLaunchIntentForPackage(pk);
    if (i == null) throw new Falha("não consegui abrir o app da Efí");
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    startActivity(i);
  }

  private String pagar(JSONObject job) throws Exception {
    String valor = job.getString("valor");                       // "70.00"
    String centavos = String.valueOf(Math.round(Double.parseDouble(valor) * 100));
    boolean chaveCpf = job.optString("tipo", "cpf").equals("cpf");
    String cpf = job.getString("chave").replaceAll("\\D", "");
    String codigo = job.getString("codigo");
    String senha = prefs().getString("senha", "");
    if (chaveCpf && cpf.length() != 11) throw new Falha("chave CPF inválida: pague manual");
    String cpfMeio = chaveCpf ? cpf.substring(3, 6) + "." + cpf.substring(6, 9) : null;

    // 1) início da Efí → Fazer Pix
    setStatus("Abrindo a Efí");
    String pk = efiPkg();
    long fim = System.currentTimeMillis() + 45000;
    int logins = 0, pins = 0, continuar = 0;
    while (true) {
      if (System.currentTimeMillis() > fim) throw new Falha("não achei o botão Fazer Pix na Efí");
      AccessibilityNodeInfo r = root();
      if (r != null && !pk.equals(String.valueOf(r.getPackageName())) && telaPin(r)) {
        if (++pins > 1) throw new Falha("o celular não desbloqueou com o PIN salvo: confira o PIN");
        digitarPin();
        fim += 15000;
        continue;
      }
      if (r == null || !pk.equals(String.valueOf(r.getPackageName()))) { abrirEfi(); sleep(3000); continue; }
      if (achar(r, "Pix Copia e Cola") != null) break;
      AccessibilityNodeInfo cc = achar(r, "Continuar como");
      if (cc != null && achar(r, "Fazer Pix") == null) {
        if (++continuar > 3) throw new Falha("a Efí ficou na tela Continuar como");
        setStatus("Entrando na Efí");
        clicar(cc);
        sleep(4000);
        fim += 15000;
        continue;
      }
      if (achar(r, "Informe sua senha") != null || achar(r, "Acesse sua conta") != null) {
        String login = prefs().getString("login", "");
        if (login.isEmpty()) throw new Falha("a Efí pediu a senha de login: salve ela no app do robô");
        AccessibilityNodeInfo c = null;
        for (AccessibilityNodeInfo n : todos()) if (n.isEditable()) { c = n; break; }
        if (c == null) { sleep(1000); continue; }
        if (++logins > 1) throw new Falha("a Efí não entrou com a senha de login salva: confira a senha");
        setStatus("Entrando na Efí");
        Bundle lb = new Bundle();
        lb.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, login);
        c.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, lb);
        sleep(800);
        AccessibilityNodeInfo e = achar(root(), "Entrar");
        if (e != null) clicar(e);
        sleep(6000);
        fim += 20000;
        continue;
      }
      AccessibilityNodeInfo b = achar(r, "Fazer Pix");
      if (b != null) { clicar(b); sleep(1500); continue; }
      performGlobalAction(GLOBAL_ACTION_BACK);
      sleep(1500);
    }

    // 2) Pix Copia e Cola
    clicar(esperar("Pix Copia e Cola", 10000));
    setStatus("Colando o código");
    AccessibilityNodeInfo campo = esperarCampo(15000);
    Bundle a = new Bundle();
    a.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, codigo);
    campo.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, a);
    sleep(800);
    if (!textoTela().contains("br.gov.bcb.pix")) {
      copiar(codigo);
      AccessibilityNodeInfo colar = achar(root(), "Colar código");
      if (colar != null) clicar(colar);
      sleep(1000);
    }
    if (!textoTela().contains("br.gov.bcb.pix")) throw new Falha("não consegui colar o código na Efí");
    clicar(esperar("Continuar", 8000));

    // 3) Validação dos dados: confere valor e CPF antes de autorizar
    setStatus("Conferindo valor e CPF");
    fim = System.currentTimeMillis() + 30000;
    AccessibilityNodeInfo autorizar;
    while ((autorizar = achar(root(), "Autorizar pagamento")) == null) {
      String erro = erroNaTela();
      if (erro != null) throw new Falha("Efí recusou o código: " + erro);
      if (System.currentTimeMillis() > fim) throw new Falha("a Efí não abriu a tela de autorizar");
      sleep(700);
    }
    sleep(800);
    if (!temValor(centavos)) throw new Falha("valor na tela da Efí diferente de R$ " + valor);
    if (cpfMeio != null && !textoTela().contains(cpfMeio)) {
      rolar();
      if (!textoTela().contains(cpfMeio)) throw new Falha("CPF na tela da Efí não é o do saque");
    }
    sleep(3000);
    for (int tent = 1; ; tent++) {
      clicar(esperar("Autorizar pagamento", 10000));
      long ate = System.currentTimeMillis() + 8000;
      boolean semSaldo = false;
      while (System.currentTimeMillis() < ate) {
        if (achar(root(), "Confirmo que li") != null) break;
        if (norm(textoTela()).contains("saldo suficiente")) { semSaldo = true; break; }
        sleep(400);
      }
      if (!semSaldo) break;
      if (tent >= 4) throw new Falha("a Efí disse que não tem saldo para este Pix");
      setStatus("Esperando a Efí carregar o saldo");
      sleep(5000);
    }

    // 4) Assinatura eletrônica
    setStatus("Digitando a senha");
    esperar("Confirmo que li", 15000);
    marcarCaixinha();
    if (!temValor(centavos)) throw new Falha("valor na assinatura diferente de R$ " + valor);
    for (int k = 0; k < senha.length(); k++) {
      AccessibilityNodeInfo t = null;
      long ate = System.currentTimeMillis() + 8000;
      while ((t = tecla(senha.charAt(k))) == null && System.currentTimeMillis() < ate) sleep(300);
      if (t == null) {
        add("Teclado da Efí mostrou: " + visiveis() + " (a " + (k + 1) + "ª letra da senha salva não está nele)");
        throw new Falha("não achei a letra da senha no teclado: a senha salva no robô é a mesma da Efí?");
      }
      String antes = visiveis();
      tocar(t);
      long mudou = System.currentTimeMillis() + 5000;
      boolean ultima = k == senha.length() - 1;
      while (antes.equals(visiveis()) && System.currentTimeMillis() < mudou) {
        if (ultima && fazerLiberado()) break;
        sleep(150);
      }
      if (antes.equals(visiveis()) && !(ultima && fazerLiberado()))
        throw new Falha("a Efí não aceitou o toque na " + (k + 1) + "ª letra");
      sleep(300);
    }
    sleep(1000);

    // daqui em diante o Pix pode ter saído: qualquer dúvida é "confira no extrato"
    JSONObject j = new JSONObject(prefs().getString("job", "{}"));
    j.put("resultado", "ER:Robô parou depois da senha: confira no extrato da Efí");
    prefs().edit().putString("job", j.toString()).commit();
    if (!sucesso()) {
      AccessibilityNodeInfo fazer = achar(root(), "Fazer Pix");
      long ate = System.currentTimeMillis() + 8000;
      while (fazer != null && !habilitado(fazer) && System.currentTimeMillis() < ate && !sucesso()) {
        sleep(400);
        fazer = achar(root(), "Fazer Pix");
      }
      if (fazer != null && !sucesso()) tocar(fazer);
    }
    setStatus("Esperando a confirmação da Efí");
    fim = System.currentTimeMillis() + 60000;
    while (!sucesso()) {
      String erro = erroNaTela();
      if (erro != null) throw new Falha("Efí: " + erro + " (confira no extrato)");
      if (System.currentTimeMillis() > fim) throw new Falha("Efí não confirmou em 1 min: confira no extrato");
      sleep(700);
    }
    sleep(1500);
    String tela = textoTela();
    Matcher m = E2E.matcher(tela.replace(" ", "").replace("\n", ""));
    String e2e = m.find() ? m.group() : "sem-e2e";
    if (!temValor(centavos)) return e2e + " (valor do comprovante não conferido)";
    return e2e;
  }

  private boolean sucesso() {
    String t = norm(textoTela());
    return t.contains("pix enviado");
  }

  private void voltarInicio() {
    for (int i = 0; i < 6; i++) {
      AccessibilityNodeInfo r = root();
      if (r != null && achar(r, "Fazer Pix") != null && achar(r, "Confirmo que li") == null) return;
      performGlobalAction(GLOBAL_ACTION_BACK);
      sleep(1200);
    }
  }

  // ---------------------------------------------------------------- tela

  /** Tela do sistema pedindo o PIN do celular (desbloqueio da Efí ou da tela). */
  private boolean telaPin(AccessibilityNodeInfo r) {
    String pn = String.valueOf(r.getPackageName());
    if (!(pn.startsWith("com.android.") || pn.startsWith("com.samsung.") || pn.startsWith("com.google.android."))) return false;
    boolean pin = norm(textoTela()).contains("pin");
    for (AccessibilityNodeInfo n : todos()) if (n.isEditable() && (pin || n.isPassword())) return true;
    return false;
  }

  private void digitarPin() throws Falha {
    String pin = prefs().getString("pin", "");
    if (pin.isEmpty()) throw new Falha("o celular pediu o PIN: salve ele no app do robô");
    setStatus("Desbloqueando com o PIN");
    AccessibilityNodeInfo c = null;
    for (AccessibilityNodeInfo n : todos()) if (n.isEditable()) { c = n; break; }
    if (c == null) throw new Falha("não achei o campo do PIN");
    Bundle a = new Bundle();
    a.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, pin);
    c.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, a);
    sleep(600);
    AccessibilityNodeInfo b = null;
    for (String t : new String[]{"Continuar", "OK", "Confirmar", "Continue", "Enter"}) {
      for (AccessibilityNodeInfo n : todos()) if (norm(txt(n)).equals(norm(t))) { b = n; break; }
      if (b != null) break;
    }
    if (b != null) clicar(b);
    else if (Build.VERSION.SDK_INT >= 30) c.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
    sleep(3000);
  }

  private AccessibilityNodeInfo root() {
    try { return getRootInActiveWindow(); } catch (Exception e) { return null; }
  }

  static String norm(String s) {
    return Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFD)
        .replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).trim();
  }

  private static String txt(AccessibilityNodeInfo n) {
    CharSequence t = n.getText();
    if (t != null && t.length() > 0) return t.toString();
    CharSequence d = n.getContentDescription();
    return d == null ? "" : d.toString();
  }

  private static void nos(AccessibilityNodeInfo n, List<AccessibilityNodeInfo> out) {
    if (n == null) return;
    out.add(n);
    for (int i = 0; i < n.getChildCount(); i++) nos(n.getChild(i), out);
  }

  private List<AccessibilityNodeInfo> todos() {
    List<AccessibilityNodeInfo> l = new ArrayList<>();
    nos(root(), l);
    return l;
  }

  private String textoTela() {
    StringBuilder b = new StringBuilder();
    for (AccessibilityNodeInfo n : todos()) {
      CharSequence t = n.getText(), d = n.getContentDescription();
      if (t != null) b.append(t).append('\n');
      if (d != null) b.append(d).append('\n');
    }
    return b.toString();
  }

  private AccessibilityNodeInfo achar(AccessibilityNodeInfo r, String texto) {
    if (r == null) return null;
    List<AccessibilityNodeInfo> l = new ArrayList<>();
    nos(r, l);
    String q = norm(texto);
    AccessibilityNodeInfo melhor = null;
    for (AccessibilityNodeInfo n : l) {
      String t = norm(txt(n));
      if (t.equals(q)) return n;
      if (melhor == null && t.contains(q) && t.length() < q.length() + 40) melhor = n;
    }
    return melhor;
  }

  private AccessibilityNodeInfo esperar(String texto, long ms) throws Falha {
    long fim = System.currentTimeMillis() + ms;
    while (System.currentTimeMillis() < fim) {
      AccessibilityNodeInfo n = achar(root(), texto);
      if (n != null) return n;
      sleep(500);
    }
    throw new Falha("não apareceu \"" + texto + "\" na Efí");
  }

  private AccessibilityNodeInfo esperarCampo(long ms) throws Falha {
    long fim = System.currentTimeMillis() + ms;
    while (System.currentTimeMillis() < fim) {
      for (AccessibilityNodeInfo n : todos()) if (n.isEditable()) return n;
      sleep(500);
    }
    throw new Falha("não achei o campo do código na Efí");
  }

  private static boolean habilitado(AccessibilityNodeInfo n) {
    for (AccessibilityNodeInfo c = n; c != null; c = c.getParent()) if (!c.isEnabled()) return false;
    return true;
  }
  private String erroNaTela() {
    for (AccessibilityNodeInfo n : todos()) {
      String t = txt(n);
      if (t.length() < 200 && ERRO.matcher(t).find()) return t.replace('\n', ' ');
    }
    return null;
  }

  /** Algum texto da tela com vírgula e os mesmos dígitos do valor (70,00 / R$ 1.234,56). */
  private static final java.util.regex.Pattern VALOR =
      java.util.regex.Pattern.compile("(\\d{1,3}(?:\\.\\d{3})+|\\d+),(\\d{2})(?!\\d)");

  /** Valores "x,yy" na tela, em centavos. */
  private List<String> valores() {
    List<String> l = new ArrayList<>();
    for (AccessibilityNodeInfo n : todos())
      for (CharSequence c : new CharSequence[] {n.getText(), n.getContentDescription()}) {
        if (c == null) continue;
        java.util.regex.Matcher m = VALOR.matcher(c);
        while (m.find()) l.add((m.group(1).replace(".", "") + m.group(2)).replaceFirst("^0+(?=\\d)", ""));
      }
    return l;
  }

  private boolean temValor(String centavos) {
    if (valores().contains(centavos)) return true;
    add("Valores na tela da Efí: " + valores());
    return false;
  }

  private boolean naTela(AccessibilityNodeInfo n) {
    if (!n.isVisibleToUser()) return false;
    Rect r = new Rect();
    n.getBoundsInScreen(r);
    return r.width() > 0 && r.height() > 0;
  }

  /** Teclas da assinatura visíveis na tela. */
  private List<AccessibilityNodeInfo> teclas() {
    List<AccessibilityNodeInfo> l = new ArrayList<>();
    for (AccessibilityNodeInfo n : todos()) {
      String x = txt(n).trim();
      if (x.length() == 1 && Character.isLetter(x.charAt(0)) && naTela(n)) l.add(n);
    }
    return l;
  }

  private boolean tecladoAberto() {
    List<AccessibilityNodeInfo> ts = teclas();
    if (ts.size() < 10) return false;
    AccessibilityNodeInfo c = achar(root(), "Confirmo que li");
    if (c == null) return true;
    Rect rc = new Rect(), rt = new Rect();
    c.getBoundsInScreen(rc);
    for (AccessibilityNodeInfo t : ts) {
      t.getBoundsInScreen(rt);
      if (Rect.intersects(rc, rt)) return false;
    }
    return true;
  }


  /** Retrato da tela para saber se um toque mudou alguma coisa. */
  private String retrato() {
    StringBuilder b = new StringBuilder();
    Rect r = new Rect();
    for (AccessibilityNodeInfo n : todos()) {
      n.getBoundsInScreen(r);
      b.append(n.getClassName()).append('|').append(txt(n)).append('|').append(n.isChecked())
          .append('|').append(n.isSelected()).append('|').append(n.isVisibleToUser()).append('|').append(r.toShortString()).append('\n');
    }
    return b.toString();
  }

  /**
   * Marca o "Confirmo que li" com toque de dedo e só segue quando o teclado da assinatura abrir.
   * Só toca de novo se o toque anterior não mudou nada na tela, para nunca desmarcar.
   */
  private void marcarCaixinha() throws Falha {
    setStatus("Marcando Confirmo que li");
    long fim = System.currentTimeMillis() + 60000;
    int toques = 0;
    while (!tecladoAberto()) {
      if (System.currentTimeMillis() > fim) {
        diagnostico();
        throw new Falha("o teclado da assinatura não abriu");
      }
      AccessibilityNodeInfo t = achar(root(), "Confirmo que li");
      AccessibilityNodeInfo cx = caixa();
      if (t == null || (cx != null && cx.isChecked())) { sleep(500); continue; }
      if (toques >= 4) {
        diagnostico();
        throw new Falha("não consegui marcar a caixinha Confirmo que li");
      }
      String antes = retrato();
      tocarCaixinha(t, toques++);
      long ate = System.currentTimeMillis() + 4000;
      while (antes.equals(retrato()) && System.currentTimeMillis() < ate) sleep(200);
      if (antes.equals(retrato())) continue;
      ate = System.currentTimeMillis() + 15000;
      while (!tecladoAberto() && System.currentTimeMillis() < ate) sleep(300);
      if (tecladoAberto()) break;
      cx = caixa();
      if (cx != null && !cx.isChecked()) continue;
      diagnostico();
      throw new Falha("toquei na caixinha mas o teclado da assinatura não abriu");
    }
    sleep(500);
  }

  private AccessibilityNodeInfo caixa() {
    for (AccessibilityNodeInfo n : todos()) if (n.isCheckable() && naTela(n)) return n;
    return null;
  }

  private void tocarCaixinha(AccessibilityNodeInfo t, int tent) throws Falha {
    AccessibilityNodeInfo cx = caixa();
    if (cx != null && !cx.isChecked() && tent % 2 == 0) { tocar(cx); return; }
    Rect r = new Rect();
    t.getBoundsInScreen(r);
    if (tent % 2 == 0) tocar(Math.max(5, r.left - r.height() * 0.75f), r.exactCenterY());
    else tocar(r.exactCenterX(), r.exactCenterY());
  }

  private void diagnostico() {
    Rect r = new Rect();
    int cx = 0, mx = 0;
    for (AccessibilityNodeInfo n : todos()) if (n.isCheckable()) { cx++; if (n.isChecked()) mx++; }
    StringBuilder b = new StringBuilder("Tela da assinatura: " + cx + " caixinha(s), " + mx + " marcada(s), " + teclas().size() + " letra(s)");
    AccessibilityNodeInfo t = achar(root(), "Confirmo que li");
    if (t != null) {
      t.getBoundsInScreen(r);
      b.append(", texto em ").append(r.toShortString());
      AccessibilityNodeInfo p = t.getParent();
      if (p != null) {
        for (int i = 0; i < p.getChildCount(); i++) {
          AccessibilityNodeInfo c = p.getChild(i);
          if (c == null) continue;
          c.getBoundsInScreen(r);
          b.append("; ").append(String.valueOf(c.getClassName()).replaceAll(".*\\.", "")).append(r.toShortString())
              .append(c.isClickable() ? " clicável" : "").append(c.isCheckable() ? " marcável" : "");
        }
      }
    }
    add(b.toString());
  }

  private boolean fazerLiberado() {
    AccessibilityNodeInfo f = achar(root(), "Fazer Pix");
    return f != null && habilitado(f);
  }

  private String visiveis() {
    StringBuilder v = new StringBuilder();
    for (AccessibilityNodeInfo n : teclas()) v.append(txt(n).trim().toUpperCase());
    return v.toString();
  }
  private AccessibilityNodeInfo tecla(char ch) {
    if (!tecladoAberto()) return null;
    for (AccessibilityNodeInfo n : teclas()) if (txt(n).trim().equalsIgnoreCase(String.valueOf(ch))) return n;
    return null;
  }

  /** Toque de dedo no centro do elemento. */
  private void tocar(AccessibilityNodeInfo n) throws Falha {
    if (n == null) throw new Falha("botão sumiu da tela");
    Rect r = new Rect();
    n.getBoundsInScreen(r);
    tocar(r.exactCenterX(), r.exactCenterY());
  }
  private void tocar(float x, float y) {
    Path p = new Path();
    p.moveTo(x, y);
    final boolean[] feito = {false};
    dispatchGesture(new GestureDescription.Builder()
        .addStroke(new GestureDescription.StrokeDescription(p, 0, 80)).build(),
        new GestureResultCallback() {
          @Override public void onCompleted(GestureDescription g) { feito[0] = true; }
          @Override public void onCancelled(GestureDescription g) { feito[0] = true; }
        }, null);
    long ate = System.currentTimeMillis() + 1500;
    while (!feito[0] && System.currentTimeMillis() < ate) sleep(50);
  }

  private void rolar() {
    for (AccessibilityNodeInfo n : todos()) {
      if (n.isScrollable()) { n.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD); sleep(1000); return; }
    }
  }

  private void clicar(AccessibilityNodeInfo n) throws Falha {
    if (n == null) throw new Falha("botão sumiu da tela");
    AccessibilityNodeInfo c = n;
    while (c != null && !c.isClickable()) c = c.getParent();
    if (c != null && c.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return;
    Rect r = new Rect();
    n.getBoundsInScreen(r);
    Path p = new Path();
    p.moveTo(r.exactCenterX(), r.exactCenterY());
    dispatchGesture(new GestureDescription.Builder()
        .addStroke(new GestureDescription.StrokeDescription(p, 0, 60)).build(), null, null);
  }

  private void copiar(String s) {
    Handler h = new Handler(Looper.getMainLooper());
    h.post(() -> ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE))
        .setPrimaryClip(ClipData.newPlainText("pix", s)));
    sleep(500);
  }
}
