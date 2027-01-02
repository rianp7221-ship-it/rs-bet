package online.realsports.robo;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
  private TextView status, logv, acess;
  private Button liga;
  private final Handler h = new Handler();

  private SharedPreferences prefs() { return getSharedPreferences("robo", MODE_PRIVATE); }

  private TextView texto(LinearLayout l, String s, int size) {
    TextView t = new TextView(this);
    t.setText(s);
    t.setTextSize(size);
    t.setTextColor(Color.WHITE);
    t.setPadding(0, 16, 0, 8);
    l.addView(t);
    return t;
  }

  private Button botao(LinearLayout l, String s, View.OnClickListener c) {
    Button b = new Button(this);
    b.setText(s);
    b.setAllCaps(false);
    b.setOnClickListener(c);
    l.addView(b);
    return b;
  }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    ScrollView sv = new ScrollView(this);
    sv.setBackgroundColor(Color.rgb(16, 24, 20));
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(LinearLayout.VERTICAL);
    l.setPadding(40, 40, 40, 40);
    sv.addView(l);

    texto(l, "Robô de Saques – Real Sports", 22);
    status = texto(l, "", 16);
    status.setTextColor(Color.rgb(255, 214, 0));

    texto(l, "1. Acessibilidade", 17);
    acess = texto(l, "", 14);
    botao(l, "Abrir Acessibilidade", v -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));
    botao(l, "Não deixar a bateria fechar o robô", v -> {
      PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
      if (pm.isIgnoringBatteryOptimizations(getPackageName())) { toast("Já está liberado"); return; }
      startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
          Uri.parse("package:" + getPackageName())));
    });

    texto(l, "2. Senha da assinatura eletrônica da Efí (as letras)", 17);
    EditText senha = new EditText(this);
    senha.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
    senha.setTextColor(Color.WHITE);
    senha.setHint(prefs().getString("senha", "").isEmpty() ? "digite a senha" : "senha salva (digite para trocar)");
    senha.setHintTextColor(Color.GRAY);
    l.addView(senha);
    botao(l, "Salvar senha", v -> {
      String s = senha.getText().toString().trim().toUpperCase();
      if (!s.matches("[A-Z]{4,12}")) { toast("A senha precisa ser só letras"); return; }
      prefs().edit().putString("senha", s).apply();
      senha.setText("");
      senha.setHint("senha salva (digite para trocar)");
      toast("Senha salva só neste celular");
    });

    texto(l, "Senha de login da Efí (a que ela pede ao abrir)", 17);
    EditText login = new EditText(this);
    login.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
    login.setTextColor(Color.WHITE);
    login.setHint(prefs().getString("login", "").isEmpty() ? "digite a senha de login" : "senha de login salva (digite para trocar)");
    login.setHintTextColor(Color.GRAY);
    l.addView(login);
    botao(l, "Salvar senha de login", v -> {
      String s = login.getText().toString();
      if (s.isEmpty()) { toast("Digite a senha de login"); return; }
      prefs().edit().putString("login", s).apply();
      login.setText("");
      login.setHint("senha de login salva (digite para trocar)");
      toast("Senha de login salva só neste celular");
    });

    texto(l, "PIN do celular (se a Efí pedir para desbloquear)", 17);
    EditText pin = new EditText(this);
    pin.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
    pin.setTextColor(Color.WHITE);
    pin.setHint(prefs().getString("pin", "").isEmpty() ? "digite o PIN" : "PIN salvo (digite para trocar)");
    pin.setHintTextColor(Color.GRAY);
    l.addView(pin);
    botao(l, "Salvar PIN", v -> {
      String s = pin.getText().toString().trim();
      if (!s.matches("[0-9]{4,16}")) { toast("O PIN precisa ser só números"); return; }
      prefs().edit().putString("pin", s).apply();
      pin.setText("");
      pin.setHint("PIN salvo (digite para trocar)");
      toast("PIN salvo só neste celular");
    });

    texto(l, "3. Teste: paga R$ 0,01 para o seu CPF", 17);
    EditText cpf = new EditText(this);
    cpf.setInputType(InputType.TYPE_CLASS_NUMBER);
    cpf.setTextColor(Color.WHITE);
    cpf.setHint("seu CPF, só números");
    cpf.setHintTextColor(Color.GRAY);
    cpf.setText(prefs().getString("cpf_teste", ""));
    l.addView(cpf);
    botao(l, "Fazer teste de R$ 0,01", v -> {
      String c = cpf.getText().toString().replaceAll("\\D", "");
      if (c.length() != 11) { toast("CPF com 11 números"); return; }
      if (RoboService.inst == null) { toast("Ligue a acessibilidade primeiro"); return; }
      prefs().edit().putString("cpf_teste", c).putString("teste", c).apply();
      toast("Teste começando: não mexa no celular");
    });

    texto(l, "4. Pagar os saques da fila", 17);
    liga = botao(l, "", v -> {
      boolean on = !prefs().getBoolean("ligado", false);
      if (on && RoboService.inst == null) { toast("Ligue a acessibilidade primeiro"); return; }
      prefs().edit().putBoolean("ligado", on).apply();
      atualizar();
    });

    texto(l, "Registro", 17);
    logv = texto(l, "", 12);
    logv.setTextColor(Color.LTGRAY);
    setContentView(sv);
  }

  private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

  private final Runnable tick = new Runnable() {
    @Override public void run() { atualizar(); h.postDelayed(this, 1000); }
  };

  private void atualizar() {
    boolean on = prefs().getBoolean("ligado", false);
    liga.setText(on ? "DESLIGAR robô" : "LIGAR robô");
    acess.setText(RoboService.inst != null ? "Ligada ✅" : "Desligada ❌  Abra Acessibilidade › Apps instalados › Robô Saques Real Sports e ligue");
    status.setText(RoboService.inst == null ? "Parado" : RoboService.status);
    StringBuilder b = new StringBuilder();
    synchronized (RoboService.log) { for (String s : RoboService.log) b.append(s).append('\n'); }
    logv.setText(b);
  }

  @Override protected void onResume() { super.onResume(); h.post(tick); }
  @Override protected void onPause() { super.onPause(); h.removeCallbacks(tick); }
}
