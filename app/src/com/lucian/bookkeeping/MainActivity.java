package com.lucian.bookkeeping;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.speech.*;
import android.text.*;
import android.text.style.*;
import android.util.Base64;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;

public class MainActivity extends Activity {
    Store store;
    String tab="customer";
    String chatContactId=null;
    HashSet<String> expandedContacts=new HashSet<>(), expandedPkgs=new HashSet<>();
    boolean listSearchOpen=false, ledgerSearchOpen=false;
    String listQuery="", ledgerQuery="", chatDraft="", chatPanel="";
    boolean voiceMode=false;
    String aiFrom=null, aiDraft=""; boolean aiBusy=false;
    String chatRegion="hk", ledgerRegion="all"; // hk 香港 / mo 澳门；总账单过滤 all/hk/mo
    List<String[]> aiMsgs=new ArrayList<>(); // {role, content}，仅本次打开期间保留
    LinearLayout aiStreamBubble=null; ScrollView aiScroll=null; long aiLastRender=0;
    String aiPendingImage=null; // AI 聊天待发送图片路径
    String cameraPath=null; int cameraReq=0;
    // avatar sheet temp state
    String tempAvatar=""; int tempAvatarColor=0xFF07C160;
    LinearLayout avatarPreviewBox=null, avatarColorBox=null; TextView avatarRemoveBtn=null;
    String avatarSheetName="";
    SpeechRecognizer speech=null;
    static final int GREEN=0xFF07C160, BUBBLE=0xFF95EC69, CHATBG=0xFFEDEDED, PAGEBG=0xFFF5F5F5,
        DARK=0xFF191919, GRAY=0xFF999999, GRAY2=0xFF888888, WEAK=0xFFBBBBBB, WEAK2=0xFFCCCCCC,
        LINE=0xFFE5E5E5, LINE2=0xFFF0F0F0, RED=0xFFFA5151, LIGHTRED=0xFFFFF1F1,
        BLUEGRAY=0xFF576B95, ORANGE=0xFFFA9D3B, DARKGREEN=0xFF046C4E, LIGHTGREEN=0xFFE7F8EF, YELLOWBAR=0xFFFFF7E6, NAVBG=0xFFF7F7F7;
    static final int[] AVATAR_COLORS={0xFF07C160,0xFFFA9D3B,0xFF576B95,0xFFFA5151,0xFF10AEFF,0xFF6467F0,0xFFFF8F1F,0xFF07A8A0};
    int dp(float v){return (int)(v*getResources().getDisplayMetrics().density+0.5f);}
    int screenW(){return getResources().getDisplayMetrics().widthPixels;}

    protected void onCreate(Bundle b){super.onCreate(b);store=new Store(this);
        chatRegion=store.settings().optString("lastRegion","hk");
        if(!chatRegion.equals("mo"))chatRegion="hk";
        showList("customer");}
    String regionName(String region){
        return "hk".equals(region)?"香港":"mo".equals(region)?"澳门":"未标记地区";
    }
    // 消息里明确写了地区就按写的来（写在后面的为准），没写用聊天里选的地区
    String detectRegion(String text,String fallback){
        if(text==null)return fallback;
        int hk=Math.max(text.lastIndexOf("香港"),text.toLowerCase().lastIndexOf("hong kong"));
        int mo=Math.max(Math.max(text.lastIndexOf("澳门"),text.lastIndexOf("澳門")),
            text.toLowerCase().lastIndexOf("macau"));
        if(hk<0&&mo<0)return fallback;
        return mo>hk?"mo":"hk";
    }
    View regionTag(String region){
        boolean hk="hk".equals(region),mo="mo".equals(region);
        TextView t=tvb(hk?"香港":mo?"澳门":"未标记地区",12,
            hk?BLUEGRAY:mo?0xFFD97C06:GRAY);
        t.setBackground(round(hk?0xFFE8EEF5:mo?0xFFFFF3E0:0xFFF0F0F0,4));
        t.setPadding(dp(8),dp(3),dp(8),dp(3));
        return t;
    }
    protected void onDestroy(){if(speech!=null){try{speech.destroy();}catch(Exception ignored){}}super.onDestroy();}
    public void onBackPressed(){
        if(aiFrom!=null){String from=aiFrom;aiFrom=null;
            if(from.equals("settings"))showSettings();else showLedger();return;}
        if(!chatPanel.isEmpty()){chatPanel="";if(chatContactId!=null)showChat(chatContactId);return;}
        if(chatContactId!=null){JSONObject c=store.contact(chatContactId);
            String t=c!=null?c.optString("type","customer"):"customer";chatContactId=null;showList(t);}
        else super.onBackPressed();
    }
    // ---------- helpers ----------
    TextView tv(String s,float size,int color){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);return t;}
    TextView tvb(String s,float size,int color){TextView t=tv(s,size,color);t.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));return t;}
    LinearLayout col(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;}
    LinearLayout row(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.HORIZONTAL);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
    GradientDrawable round(int color,float radius){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;}
    GradientDrawable roundStroke(int color,float radius,int strokeColor){GradientDrawable d=round(color,radius);d.setStroke(Math.max(1,dp(0.7f)),strokeColor);return d;}
    Drawable pressBg(int normal,int pressed,float radius){
        StateListDrawable s=new StateListDrawable();
        s.addState(new int[]{android.R.attr.state_pressed},round(pressed,radius));
        s.addState(new int[]{},round(normal,radius));return s;}
    void show(View root){setContentView(root);root.setAlpha(0f);
        root.animate().alpha(1f).setDuration(160).start();}
    ScrollView scroll(View content){ScrollView s=new ScrollView(this);s.setFillViewport(true);
        s.addView(content);s.setLayoutParams(new LinearLayout.LayoutParams(-1,0,1));return s;}
    void toast(String s){Toast.makeText(this,s,Toast.LENGTH_SHORT).show();}
    View hline(int color,int left){View v=new View(this);v.setBackgroundColor(color);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,Math.max(1,dp(0.6f)));lp.leftMargin=dp(left);
        v.setLayoutParams(lp);return v;}
    EditText input(String hint){EditText e=new EditText(this);e.setHint(hint);e.setTextSize(16);e.setTextColor(DARK);
        e.setHintTextColor(WEAK);e.setBackground(round(PAGEBG,8));
        e.setPadding(dp(12),dp(10),dp(12),dp(10));e.setMinHeight(dp(44));return e;}
    TextView greenBtn(String s){TextView b=tvb(s,16,Color.WHITE);b.setGravity(Gravity.CENTER);
        b.setBackground(pressBg(GREEN,0xFF06AD56,12));b.setPadding(dp(16),dp(13),dp(16),dp(13));return b;}
    TextView grayBtn(String s,int fg){TextView b=tv(s,16,fg);b.setGravity(Gravity.CENTER);
        b.setBackground(pressBg(0xFFF0F0F0,0xFFE4E4E4,12));b.setPadding(dp(16),dp(13),dp(16),dp(13));return b;}
    String displayName(JSONObject c){String r=c.optString("remark").trim();return r.isEmpty()?c.optString("name"):r;}
    String dateLabel(String date){
        try{SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.CHINA);Date d=f.parse(date);
            Calendar cal=Calendar.getInstance();cal.setTime(d);
            String[] wk={"周日","周一","周二","周三","周四","周五","周六"};
            return new SimpleDateFormat("M月d日",Locale.CHINA).format(d)+" "+wk[cal.get(Calendar.DAY_OF_WEEK)-1];
        }catch(Exception e){return date;}
    }
    void pickDate(Runnable after){
        try{SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.CHINA);
            Calendar cal=Calendar.getInstance();cal.setTime(f.parse(store.date()));
            new DatePickerDialog(this,(v,y,m,d)->{
                try{store.settings().put("date",String.format(Locale.CHINA,"%04d-%02d-%02d",y,m+1,d));}catch(Exception ignored){}
                store.save();after.run();
            },cal.get(Calendar.YEAR),cal.get(Calendar.MONTH),cal.get(Calendar.DAY_OF_MONTH)).show();
        }catch(Exception ignored){}
    }
    void shiftDate(int days){
        try{SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.CHINA);
            Calendar cal=Calendar.getInstance();cal.setTime(f.parse(store.date()));
            cal.add(Calendar.DAY_OF_MONTH,days);
            store.settings().put("date",f.format(cal.getTime()));store.save();
        }catch(Exception ignored){}
    }
    // ---------- icons ----------
    class IconView extends View{
        int kind,color;float sw=1.7f;
        IconView(int k,int c){super(MainActivity.this);kind=k;color=c;}
        IconView(int k,int c,float s){super(MainActivity.this);kind=k;color=c;sw=s;}
        protected void onDraw(Canvas cv){
            Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);p.setColor(color);p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(dp(sw));p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeJoin(Paint.Join.ROUND);
            float w=getWidth(),h=getHeight(),cx=w/2,cy=h/2,u=Math.min(w,h)/30f;
            Path path=new Path();
            switch(kind){
            case 0: // double bubbles
                cv.drawRoundRect(new RectF(cx-11*u,cy-9*u,cx+3*u,cy+3*u),4*u,4*u,p);
                path.moveTo(cx-7*u,cy+3*u);path.lineTo(cx-8*u,cy+8*u);path.lineTo(cx-2*u,cy+3*u);cv.drawPath(path,p);
                cv.drawRoundRect(new RectF(cx-2*u,cy-3*u,cx+11*u,cy+9*u),4*u,4*u,p);
                path.reset();path.moveTo(cx+6*u,cy+9*u);path.lineTo(cx+8*u,cy+13*u);path.lineTo(cx+2*u,cy+9*u);cv.drawPath(path,p);
                break;
            case 1: // shop
                path.moveTo(cx-11*u,cy-4*u);path.lineTo(cx-8*u,cy-11*u);path.lineTo(cx+8*u,cy-11*u);path.lineTo(cx+11*u,cy-4*u);
                cv.drawPath(path,p);
                for(int i=0;i<4;i++)cv.drawArc(new RectF(cx-11*u+i*5.5f*u,cy-7*u,cx-5.5f*u+i*5.5f*u,cy-1*u),0,180,false,p);
                cv.drawLine(cx-9*u,cy-1*u,cx-9*u,cy+11*u,p);cv.drawLine(cx+9*u,cy-1*u,cx+9*u,cy+11*u,p);
                cv.drawLine(cx-9*u,cy+11*u,cx+9*u,cy+11*u,p);
                cv.drawRoundRect(new RectF(cx-4*u,cy+2*u,cx+4*u,cy+11*u),1*u,1*u,p);
                break;
            case 2: // receipt
                path.moveTo(cx-8*u,cy-12*u);path.lineTo(cx+8*u,cy-12*u);path.lineTo(cx+8*u,cy+12*u);
                path.lineTo(cx+4*u,cy+9*u);path.lineTo(cx,cy+12*u);path.lineTo(cx-4*u,cy+9*u);path.lineTo(cx-8*u,cy+12*u);
                path.close();cv.drawPath(path,p);
                cv.drawLine(cx-4.5f*u,cy-6*u,cx+4.5f*u,cy-6*u,p);
                cv.drawLine(cx-4.5f*u,cy-1*u,cx+4.5f*u,cy-1*u,p);
                cv.drawLine(cx-4.5f*u,cy+4*u,cx+1.5f*u,cy+4*u,p);
                break;
            case 3: // gear
                cv.drawCircle(cx,cy,4.2f*u,p);
                for(int i=0;i<8;i++){double a=i*Math.PI/4;
                    cv.drawLine(cx+(float)Math.cos(a)*7.6f*u,cy+(float)Math.sin(a)*7.6f*u,
                                cx+(float)Math.cos(a)*11*u,cy+(float)Math.sin(a)*11*u,p);}
                break;
            case 4: // search
                cv.drawCircle(cx-2.5f*u,cy-2.5f*u,7.5f*u,p);
                cv.drawLine(cx+3*u,cy+3*u,cx+10*u,cy+10*u,p);break;
            case 5: // plus
                cv.drawLine(cx-9*u,cy,cx+9*u,cy,p);cv.drawLine(cx,cy-9*u,cx,cy+9*u,p);break;
            case 6: // back chevron
                path.moveTo(cx+5*u,cy-10*u);path.lineTo(cx-5*u,cy);path.lineTo(cx+5*u,cy+10*u);cv.drawPath(path,p);break;
            case 7: { // dots
                Paint fp=new Paint(Paint.ANTI_ALIAS_FLAG);fp.setColor(color);
                cv.drawCircle(cx-8*u,cy,2.1f*u,fp);cv.drawCircle(cx,cy,2.1f*u,fp);cv.drawCircle(cx+8*u,cy,2.1f*u,fp);break;}
            case 8: // mic
                cv.drawRoundRect(new RectF(cx-4.5f*u,cy-12*u,cx+4.5f*u,cy+3*u),4.5f*u,4.5f*u,p);
                cv.drawArc(new RectF(cx-8.5f*u,cy-5*u,cx+8.5f*u,cy+9*u),0,180,false,p);
                cv.drawLine(cx,cy+9*u,cx,cy+13*u,p);break;
            case 9: // keyboard
                cv.drawRoundRect(new RectF(cx-12*u,cy-8*u,cx+12*u,cy+8*u),2.5f*u,2.5f*u,p);
                Paint fp2=new Paint(Paint.ANTI_ALIAS_FLAG);fp2.setColor(color);
                for(int r=0;r<2;r++)for(int i=0;i<5;i++)cv.drawCircle(cx-8*u+i*4*u,cy-3.5f*u+r*5*u,1.15f*u,fp2);
                cv.drawLine(cx-5*u,cy+5*u,cx+5*u,cy+5*u,p);break;
            case 10: // emoji
                cv.drawCircle(cx,cy,11*u,p);
                Paint fp3=new Paint(Paint.ANTI_ALIAS_FLAG);fp3.setColor(color);
                cv.drawCircle(cx-4*u,cy-3*u,1.4f*u,fp3);cv.drawCircle(cx+4*u,cy-3*u,1.4f*u,fp3);
                cv.drawArc(new RectF(cx-6*u,cy-4*u,cx+6*u,cy+7*u),25,130,false,p);break;
            case 11: // album
                cv.drawRoundRect(new RectF(cx-11*u,cy-10*u,cx+11*u,cy+10*u),3*u,3*u,p);
                cv.drawCircle(cx-5*u,cy-4*u,2.4f*u,p);
                path.moveTo(cx-11*u,cy+7*u);path.lineTo(cx-3*u,cy-1*u);path.lineTo(cx+2*u,cy+4*u);
                path.lineTo(cx+6*u,cy);path.lineTo(cx+11*u,cy+5*u);cv.drawPath(path,p);break;
            case 12: // camera
                cv.drawRoundRect(new RectF(cx-12*u,cy-8*u,cx+12*u,cy+10*u),3*u,3*u,p);
                path.moveTo(cx-5*u,cy-8*u);path.lineTo(cx-3*u,cy-12*u);path.lineTo(cx+3*u,cy-12*u);path.lineTo(cx+5*u,cy-8*u);
                cv.drawPath(path,p);cv.drawCircle(cx,cy+1*u,4.6f*u,p);break;
            case 13: // file
                path.moveTo(cx-8*u,cy-12*u);path.lineTo(cx+3*u,cy-12*u);path.lineTo(cx+8*u,cy-7*u);
                path.lineTo(cx+8*u,cy+12*u);path.lineTo(cx-8*u,cy+12*u);path.close();cv.drawPath(path,p);
                path.reset();path.moveTo(cx+3*u,cy-12*u);path.lineTo(cx+3*u,cy-7*u);path.lineTo(cx+8*u,cy-7*u);cv.drawPath(path,p);
                break;
            case 15: { // AI sparkles
                path.moveTo(cx-3*u,cy-12*u);path.lineTo(cx-0.5f*u,cy-5*u);path.lineTo(cx+6*u,cy-3*u);
                path.lineTo(cx-0.5f*u,cy-1*u);path.lineTo(cx-3*u,cy+6*u);path.lineTo(cx-5.5f*u,cy-1*u);
                path.lineTo(cx-12*u,cy-3*u);path.lineTo(cx-5.5f*u,cy-5*u);path.close();cv.drawPath(path,p);
                path.reset();
                path.moveTo(cx+7*u,cy+1*u);path.lineTo(cx+8.2f*u,cy+4.8f*u);path.lineTo(cx+12*u,cy+6*u);
                path.lineTo(cx+8.2f*u,cy+7.2f*u);path.lineTo(cx+7*u,cy+11*u);path.lineTo(cx+5.8f*u,cy+7.2f*u);
                path.lineTo(cx+2*u,cy+6*u);path.lineTo(cx+5.8f*u,cy+4.8f*u);path.close();cv.drawPath(path,p);
                break;}
            case 14: // close
                cv.drawLine(cx-7*u,cy-7*u,cx+7*u,cy+7*u,p);cv.drawLine(cx+7*u,cy-7*u,cx-7*u,cy+7*u,p);break;
            }
        }
    }
    View iconBtn(int kind,int color,int sizeDp,int touchDp,Runnable onClick){
        FrameLayout f=new FrameLayout(this);
        f.setLayoutParams(new LinearLayout.LayoutParams(dp(touchDp),dp(touchDp)));
        IconView iv=new IconView(kind,color);
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(dp(sizeDp),dp(sizeDp),Gravity.CENTER);
        f.addView(iv,lp);
        f.setBackground(pressBg(0x00000000,0x14000000,touchDp/2f));
        if(onClick!=null)f.setOnClickListener(v->onClick.run());
        return f;
    }
    // ---------- avatar ----------
    Bitmap decodeB64(String b64){
        try{byte[] bytes=Base64.decode(b64,Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes,0,bytes.length);}catch(Exception e){return null;}
    }
    void roundClip(View v,float radiusDp){
        v.setClipToOutline(true);
        v.setOutlineProvider(new ViewOutlineProvider(){
            public void getOutline(View view,Outline o){o.setRoundRect(0,0,view.getWidth(),view.getHeight(),dp(radiusDp));}});
    }
    View avatarView(JSONObject c,int sizeDp){
        FrameLayout f=new FrameLayout(this);
        f.setLayoutParams(new LinearLayout.LayoutParams(dp(sizeDp),dp(sizeDp)));
        String img=c==null?"":c.optString("avatar");
        Bitmap bm=img.isEmpty()?null:decodeB64(img);
        if(bm!=null){
            ImageView iv=new ImageView(this);iv.setImageBitmap(bm);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            iv.setLayoutParams(new FrameLayout.LayoutParams(-1,-1));roundClip(iv,6);f.addView(iv);
        }else{
            String name=c==null?"我":displayName(c);
            int color=c!=null&&c.has("avatarColor")?c.optInt("avatarColor")
                :AVATAR_COLORS[Math.abs(name.hashCode())%AVATAR_COLORS.length];
            TextView t=tvb(name.isEmpty()?"?":name.substring(0,1),Math.max(13,sizeDp*0.42f),Color.WHITE);
            t.setGravity(Gravity.CENTER);t.setBackground(round(color,6));
            t.setLayoutParams(new FrameLayout.LayoutParams(-1,-1));f.addView(t);
        }
        return f;
    }
    View selfAvatar(int sizeDp){
        TextView t=tvb("我",Math.max(13,sizeDp*0.42f),Color.WHITE);t.setGravity(Gravity.CENTER);
        t.setBackground(round(BLUEGRAY,6));
        t.setLayoutParams(new LinearLayout.LayoutParams(dp(sizeDp),dp(sizeDp)));return t;
    }
    View billAvatar(int sizeDp){
        FrameLayout f=new FrameLayout(this);f.setBackground(round(GREEN,6));
        f.setLayoutParams(new LinearLayout.LayoutParams(dp(sizeDp),dp(sizeDp)));
        IconView iv=new IconView(2,Color.WHITE,1.9f);
        f.addView(iv,new FrameLayout.LayoutParams(dp(sizeDp*0.62f),dp(sizeDp*0.62f),Gravity.CENTER));
        return f;
    }
    View badge(String text){
        TextView t=tvb(text,11,Color.WHITE);t.setGravity(Gravity.CENTER);
        t.setBackground(round(RED,9));t.setPadding(dp(5),dp(1),dp(5),dp(1));
        t.setMinWidth(dp(18));return t;
    }
    // ---------- dialogs / sheets ----------
    Dialog bottomSheet(View content){
        Dialog d=new Dialog(this);d.requestWindowFeature(Window.FEATURE_NO_TITLE);
        d.setContentView(content);
        Window w=d.getWindow();
        if(w!=null){w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            w.setLayout(-1,-2);w.setGravity(Gravity.BOTTOM);w.setDimAmount(0.45f);}
        d.show();
        content.setTranslationY(dp(320));
        content.animate().translationY(0).setDuration(180)
            .setInterpolator(new android.view.animation.DecelerateInterpolator()).start();
        return d;
    }
    void confirm(String title,String msg,Runnable ok){confirmBtn(title,msg,"确定",ok);}
    void confirmBtn(String title,String msg,String okLabel,Runnable ok){
        LinearLayout box=col();box.setBackground(round(Color.WHITE,16));
        box.setPadding(dp(22),dp(22),dp(22),dp(16));
        TextView t=tvb(title,17,DARK);t.setGravity(Gravity.CENTER);box.addView(t);
        TextView m=tv(msg,14,GRAY2);m.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams mlp=new LinearLayout.LayoutParams(-1,-2);
        mlp.topMargin=dp(10);mlp.bottomMargin=dp(18);box.addView(m,mlp);
        LinearLayout btns=row();
        Dialog[] holder=new Dialog[1];
        TextView cancel=grayBtn("取消",DARK);
        cancel.setOnClickListener(v->holder[0].dismiss());
        btns.addView(cancel,new LinearLayout.LayoutParams(0,-2,1));
        View sp=new View(this);sp.setLayoutParams(new LinearLayout.LayoutParams(dp(12),1));btns.addView(sp);
        TextView sure=tvb(okLabel,16,Color.WHITE);sure.setGravity(Gravity.CENTER);
        sure.setBackground(pressBg(RED,0xFFE04545,12));sure.setPadding(dp(16),dp(13),dp(16),dp(13));
        sure.setOnClickListener(v->{holder[0].dismiss();ok.run();});
        btns.addView(sure,new LinearLayout.LayoutParams(0,-2,1));
        box.addView(btns);
        Dialog d=new Dialog(this);d.requestWindowFeature(Window.FEATURE_NO_TITLE);
        d.setContentView(box);holder[0]=d;
        Window w=d.getWindow();
        if(w!=null){w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            w.setLayout(dp(320),-2);w.setGravity(Gravity.CENTER);w.setDimAmount(0.45f);}
        d.show();
    }
    // ---------- problem counts ----------
    int billProblems(JSONObject b){
        if(b==null||b.optBoolean("void")||b.optBoolean("recognizing"))return 0;
        int n=0;JSONArray iss=b.optJSONArray("issues");if(iss!=null)n+=iss.length();
        JSONArray its=b.optJSONArray("items");
        if(its!=null)for(int j=0;j<its.length();j++){JSONObject it=its.optJSONObject(j);
            if(it!=null&&!it.optString("problem").isEmpty())n++;}
        return n;
    }
    int contactProblems(String contactId,String date){
        int n=0;for(int i=0;i<store.bills().length();i++){JSONObject b=store.bills().optJSONObject(i);
            if(b!=null&&b.optString("contactId").equals(contactId)&&b.optString("date").equals(date))n+=billProblems(b);}
        return n;
    }
    int dayProblems(String date){
        int n=0;for(int i=0;i<store.bills().length();i++){JSONObject b=store.bills().optJSONObject(i);
            if(b!=null&&b.optString("date").equals(date))n+=billProblems(b);}
        return n;
    }
    // ---------- bottom nav ----------
    LinearLayout bottomNav(){
        LinearLayout wrap=col();wrap.setBackgroundColor(NAVBG);
        wrap.addView(hline(LINE,0));
        LinearLayout nav=row();nav.setPadding(dp(4),dp(10),dp(4),dp(10));
        String[][] items={{"customer","客户","0"},{"supplier","供应商","1"},{"ledger","总账单","2"},{"settings","设置","3"}};
        for(String[] it:items){
            boolean sel=tab.equals(it[0]);
            LinearLayout cell=col();cell.setGravity(Gravity.CENTER);
            cell.setBackground(pressBg(0x00000000,0x0D000000,0));
            FrameLayout iconWrap=new FrameLayout(this);
            iconWrap.setLayoutParams(new LinearLayout.LayoutParams(dp(34),dp(30)));
            IconView icon=new IconView(Integer.parseInt(it[2]),sel?GREEN:0xFF666666,sel?2.1f:1.7f);
            iconWrap.addView(icon,new FrameLayout.LayoutParams(dp(27),dp(27),Gravity.CENTER));
            if(it[0].equals("ledger")){
                int probs=dayProblems(store.date());
                if(probs>0){View bd=badge(String.valueOf(probs));
                    FrameLayout.LayoutParams blp=new FrameLayout.LayoutParams(-2,-2,Gravity.TOP|Gravity.RIGHT);
                    blp.rightMargin=-dp(4);iconWrap.addView(bd,blp);}
            }
            cell.addView(iconWrap);
            TextView t=tv(it[1],12,sel?GREEN:0xFF666666);t.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams tlp=new LinearLayout.LayoutParams(-2,-2);tlp.topMargin=dp(2);
            cell.addView(t,tlp);
            cell.setOnClickListener(v->{if(tab.equals(it[0]))return;tab=it[0];chatContactId=null;chatPanel="";
                if(it[0].equals("ledger"))showLedger();
                else if(it[0].equals("settings"))showSettings();
                else showList(it[0]);});
            nav.addView(cell,new LinearLayout.LayoutParams(0,-2,1));
        }
        wrap.addView(nav);
        wrap.setOnApplyWindowInsetsListener((v,insets)->{
            int bottom=insets.getSystemWindowInsetBottom();
            nav.setPadding(dp(4),dp(10),dp(4),dp(10)+bottom);return insets;});
        return wrap;
    }
    // centered title top bar (list / ledger / settings)
    LinearLayout titleBar(String title,String subtitle,int bg,boolean searchBtn,Runnable onSearch,Runnable onPlus){
        return titleBar(title,subtitle,bg,searchBtn,onSearch,onPlus,null);
    }
    LinearLayout titleBar(String title,String subtitle,int bg,boolean searchBtn,Runnable onSearch,Runnable onPlus,Runnable onAi){
        LinearLayout bar=new LinearLayout(this);bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);bar.setBackgroundColor(bg);
        bar.setPadding(dp(8),dp(6),dp(8),dp(6));
        bar.setLayoutParams(new LinearLayout.LayoutParams(-1,dp(56)));
        LinearLayout left=row();left.setLayoutParams(new LinearLayout.LayoutParams(dp(84),-1));
        bar.addView(left);
        LinearLayout mid=col();mid.setGravity(Gravity.CENTER);
        TextView t=tvb(title,17,DARK);t.setGravity(Gravity.CENTER);mid.addView(t);
        if(subtitle!=null){TextView s=tv(subtitle,11,GRAY);s.setGravity(Gravity.CENTER);mid.addView(s);}
        bar.addView(mid,new LinearLayout.LayoutParams(0,-1,1));
        LinearLayout right=row();right.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);
        right.setLayoutParams(new LinearLayout.LayoutParams(dp(84),-1));
        if(searchBtn)right.addView(iconBtn(4,DARK,21,40,onSearch));
        if(onAi!=null)right.addView(iconBtn(15,DARKGREEN,22,40,onAi));
        if(onPlus!=null)right.addView(iconBtn(5,DARK,21,40,onPlus));
        bar.addView(right);
        return bar;
    }
    // ---------- contact list ----------
    void showList(String type){
        tab=type;chatContactId=null;chatPanel="";
        LinearLayout root=col();root.setBackgroundColor(Color.WHITE);
        LinearLayout bar=titleBar(type.equals("customer")?"客户":"供应商",dateLabel(store.date())+" ▾",
            PAGEBG,true,()->{listSearchOpen=!listSearchOpen;showList(type);},()->editContact(type,null));
        // tapping subtitle area picks date: whole bar center
        bar.getChildAt(1).setOnClickListener(v->pickDate(()->showList(type)));
        root.addView(bar);
        if(listSearchOpen){
            LinearLayout sw=row();sw.setBackgroundColor(PAGEBG);sw.setPadding(dp(12),dp(8),dp(12),dp(8));
            EditText search=input("搜索"+(type.equals("customer")?"客户":"供应商"));
            search.setBackground(round(Color.WHITE,8));search.setTextSize(15);search.setMinHeight(dp(38));
            search.setText(listQuery);search.setSelection(listQuery.length());
            sw.addView(search,new LinearLayout.LayoutParams(0,-2,1));
            TextView cancel=tv("取消",15,GREEN);cancel.setPadding(dp(12),dp(6),dp(2),dp(6));
            cancel.setOnClickListener(v->{listSearchOpen=false;listQuery="";showList(type);});
            sw.addView(cancel);root.addView(sw);
            search.addTextChangedListener(new TextWatcher(){
                public void afterTextChanged(Editable s){listQuery=s.toString();refreshListBody(type);}
                public void beforeTextChanged(CharSequence s,int a,int b,int c){}
                public void onTextChanged(CharSequence s,int a,int b,int c){}});
            search.requestFocus();
        }
        LinearLayout body=col();body.setTag("listBody");
        root.addView(scroll(body));root.addView(bottomNav());
        show(root);fillListBody(body,type);
    }
    void refreshListBody(String type){
        View body=getWindow().getDecorView().findViewWithTag("listBody");
        if(body instanceof LinearLayout)fillListBody((LinearLayout)body,type);
    }
    String lastSummary(String contactId){
        String s="";long best=-1;
        for(int i=0;i<store.messages().length();i++){JSONObject m=store.messages().optJSONObject(i);
            if(m!=null&&m.optString("contactId").equals(contactId)&&m.optLong("ts")>best){best=m.optLong("ts");
                s=m.optBoolean("recalled")?"你撤回了一条消息":(!m.optString("image").isEmpty()?"[图片]":m.optString("text"));}}
        return s;
    }
    long lastTs(String contactId){
        long best=0;
        for(int i=0;i<store.messages().length();i++){JSONObject m=store.messages().optJSONObject(i);
            if(m!=null&&m.optString("contactId").equals(contactId))best=Math.max(best,m.optLong("ts"));}
        return best;
    }
    String timeLabel(long ts){
        if(ts<=0)return "";
        Calendar c=Calendar.getInstance();c.setTimeInMillis(ts);
        Calendar now=Calendar.getInstance();
        if(c.get(Calendar.YEAR)==now.get(Calendar.YEAR)&&c.get(Calendar.DAY_OF_YEAR)==now.get(Calendar.DAY_OF_YEAR))
            return new SimpleDateFormat("HH:mm",Locale.CHINA).format(new Date(ts));
        if(c.get(Calendar.YEAR)==now.get(Calendar.YEAR))
            return new SimpleDateFormat("M月d日",Locale.CHINA).format(new Date(ts));
        return new SimpleDateFormat("yyyy/M/d",Locale.CHINA).format(new Date(ts));
    }
    void fillListBody(LinearLayout list,String type){
        list.removeAllViews();list.setBackgroundColor(Color.WHITE);
        String q=listQuery.trim();boolean any=false;
        List<JSONObject> contacts=new ArrayList<>();
        for(int i=0;i<store.contacts().length();i++){JSONObject c=store.contacts().optJSONObject(i);
            if(c==null||!c.optString("type").equals(type))continue;
            if(!q.isEmpty()&&!displayName(c).contains(q)&&!c.optString("name").contains(q))continue;
            contacts.add(c);}
        Collections.sort(contacts,(a,b)->Long.compare(lastTs(b.optString("id")),lastTs(a.optString("id"))));
        for(JSONObject c:contacts){
            any=true;String cid=c.optString("id");
            LinearLayout r=row();r.setPadding(dp(16),dp(12),dp(16),dp(12));
            r.setBackground(pressBg(Color.WHITE,PAGEBG,0));
            FrameLayout avWrap=new FrameLayout(this);
            avWrap.setLayoutParams(new LinearLayout.LayoutParams(dp(54),dp(52)));
            avWrap.addView(avatarView(c,48));
            int probs=contactProblems(cid,store.date());
            if(probs>0){View bd=badge(String.valueOf(probs));
                FrameLayout.LayoutParams blp=new FrameLayout.LayoutParams(-2,-2,Gravity.TOP|Gravity.RIGHT);
                avWrap.addView(bd,blp);}
            r.addView(avWrap);
            LinearLayout mid=col();mid.setPadding(dp(12),0,dp(8),0);
            LinearLayout nameRow=row();
            TextView nameTv=tvb(displayName(c),16,DARK);nameTv.setSingleLine(true);
            nameTv.setEllipsize(TextUtils.TruncateAt.END);
            nameRow.addView(nameTv,new LinearLayout.LayoutParams(0,-2,1));
            nameRow.addView(tv(timeLabel(lastTs(cid)),12,WEAK));
            mid.addView(nameRow);
            String summary=lastSummary(cid);
            LinearLayout subRow=row();
            TextView st=tv(summary,13,GRAY);st.setSingleLine(true);st.setEllipsize(TextUtils.TruncateAt.END);
            subRow.addView(st,new LinearLayout.LayoutParams(0,-2,1));
            int total=store.contactDayTotal(cid,store.date());
            if(total!=0)subRow.addView(tv("¥"+total,12,GREEN));
            if(probs>0){TextView pt=tv(" "+probs+"处待核对",12,RED);subRow.addView(pt);}
            LinearLayout.LayoutParams slp=new LinearLayout.LayoutParams(-1,-2);slp.topMargin=dp(4);
            mid.addView(subRow,slp);
            r.addView(mid,new LinearLayout.LayoutParams(0,-2,1));
            r.setOnClickListener(v->showChat(cid));
            list.addView(r);list.addView(hline(LINE2,76));
        }
        if(!any){
            LinearLayout empty=col();empty.setGravity(Gravity.CENTER);
            empty.setPadding(dp(32),dp(90),dp(32),dp(32));
            FrameLayout ic=new FrameLayout(this);ic.setBackground(round(0xFFE7F8EF,16));
            ic.setLayoutParams(new LinearLayout.LayoutParams(dp(72),dp(72)));
            ic.addView(new IconView(0,GREEN,1.6f),new FrameLayout.LayoutParams(dp(40),dp(40),Gravity.CENTER));
            empty.addView(ic);
            TextView t=tvb("还没有"+(type.equals("customer")?"客户":"供应商"),17,DARK);
            LinearLayout.LayoutParams tlp=new LinearLayout.LayoutParams(-2,-2);tlp.topMargin=dp(16);
            empty.addView(t,tlp);
            TextView s=tv(q.isEmpty()?"添加后就能像聊天一样发账目记账":"没有找到匹配的联系人",13,GRAY);
            LinearLayout.LayoutParams slp2=new LinearLayout.LayoutParams(-2,-2);slp2.topMargin=dp(6);slp2.bottomMargin=dp(20);
            empty.addView(s,slp2);
            if(q.isEmpty()){TextView add=greenBtn("添加"+(type.equals("customer")?"客户":"供应商"));
                add.setOnClickListener(v->editContact(type,null));empty.addView(add);}
            list.addView(empty);
        }
    }
    // ---------- contact create/edit sheet ----------
    void editContact(String type,String id){
        JSONObject exist=id==null?null:store.contact(id);
        tempAvatar=exist==null?"":exist.optString("avatar");
        avatarSheetName=exist==null?"":displayName(exist);
        tempAvatarColor=exist!=null&&exist.has("avatarColor")?exist.optInt("avatarColor")
            :(exist==null?AVATAR_COLORS[0]
            :AVATAR_COLORS[Math.abs(displayName(exist).hashCode())%AVATAR_COLORS.length]);
        LinearLayout sheet=col();sheet.setBackground(roundTop(Color.WHITE,16));
        sheet.setPadding(dp(20),dp(14),dp(20),dp(24));
        LinearLayout head=row();
        head.addView(tv("",17,DARK),new LinearLayout.LayoutParams(dp(36),-2));
        TextView title=tvb(exist==null?"新建"+(type.equals("customer")?"客户":"供应商")
            :"编辑"+(type.equals("customer")?"客户":"供应商"),17,DARK);
        title.setGravity(Gravity.CENTER);
        head.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        Dialog[] holder=new Dialog[1];
        FrameLayout close=new FrameLayout(this);close.setBackground(round(0xFFF0F0F0,18));
        close.setLayoutParams(new LinearLayout.LayoutParams(dp(36),dp(36)));
        close.addView(new IconView(14,0xFF666666,1.8f),new FrameLayout.LayoutParams(dp(16),dp(16),Gravity.CENTER));
        close.setOnClickListener(v->holder[0].dismiss());
        head.addView(close);sheet.addView(head);
        avatarPreviewBox=col();avatarPreviewBox.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams aplp=new LinearLayout.LayoutParams(-1,-2);aplp.topMargin=dp(16);
        sheet.addView(avatarPreviewBox,aplp);
        LinearLayout btnRow=row();btnRow.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams brlp=new LinearLayout.LayoutParams(-1,-2);brlp.topMargin=dp(12);
        TextView up=tv("上传头像",13,DARK);up.setBackground(pressBg(0xFFF0F0F0,0xFFE4E4E4,14));
        up.setPadding(dp(16),dp(7),dp(16),dp(7));
        up.setOnClickListener(v->{Intent it=new Intent(Intent.ACTION_GET_CONTENT);it.setType("image/*");
            startActivityForResult(it,1004);});
        btnRow.addView(up);
        TextView cam=tv("拍照",13,DARK);cam.setBackground(pressBg(0xFFF0F0F0,0xFFE4E4E4,14));
        cam.setPadding(dp(16),dp(7),dp(16),dp(7));
        LinearLayout.LayoutParams camlp=new LinearLayout.LayoutParams(-2,-2);camlp.leftMargin=dp(10);
        cam.setOnClickListener(v->launchCamera(1005));
        btnRow.addView(cam,camlp);
        avatarRemoveBtn=tv("移除头像",13,RED);
        avatarRemoveBtn.setPadding(dp(14),dp(7),dp(4),dp(7));
        avatarRemoveBtn.setOnClickListener(v->{tempAvatar="";refreshAvatarSheet();});
        btnRow.addView(avatarRemoveBtn);
        sheet.addView(btnRow,brlp);
        avatarColorBox=row();avatarColorBox.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams aclp=new LinearLayout.LayoutParams(-1,-2);aclp.topMargin=dp(14);
        sheet.addView(avatarColorBox,aclp);
        TextView hint=tv("不上传头像也可以，将使用彩色首字头像",12,WEAK);hint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hlp=new LinearLayout.LayoutParams(-1,-2);hlp.topMargin=dp(10);
        sheet.addView(hint,hlp);
        TextView nameLabel=tv("名称",13,0xFF666666);
        LinearLayout.LayoutParams nllp=new LinearLayout.LayoutParams(-1,-2);nllp.topMargin=dp(18);nllp.bottomMargin=dp(6);
        sheet.addView(nameLabel,nllp);
        EditText name=input("填写"+(type.equals("customer")?"客户":"供应商")+"名称");
        if(exist!=null)name.setText(exist.optString("name"));
        name.addTextChangedListener(new TextWatcher(){
            public void afterTextChanged(Editable s){avatarSheetName=s.toString().trim();refreshAvatarSheet();}
            public void beforeTextChanged(CharSequence s,int a,int b,int c){}
            public void onTextChanged(CharSequence s,int a,int b,int c){}});
        sheet.addView(name);
        EditText remark=null;
        if(exist!=null){
            TextView rl=tv("备注",13,0xFF666666);
            LinearLayout.LayoutParams rllp=new LinearLayout.LayoutParams(-1,-2);rllp.topMargin=dp(14);rllp.bottomMargin=dp(6);
            sheet.addView(rl,rllp);
            remark=input("备注（可选，列表优先显示备注）");remark.setText(exist.optString("remark"));
            sheet.addView(remark);
        }
        final EditText remarkF=remark;
        TextView save=greenBtn(exist==null?"创建":"保存");
        LinearLayout.LayoutParams svlp=new LinearLayout.LayoutParams(-1,-2);svlp.topMargin=dp(22);
        save.setOnClickListener(v->{
            String n=name.getText().toString().trim();
            if(n.isEmpty()){toast("名称不能为空");return;}
            try{
                JSONObject c=exist;
                if(c==null){c=new JSONObject();c.put("id",Store.uid());c.put("type",type);store.contacts().put(c);}
                c.put("name",n);
                if(remarkF!=null)c.put("remark",remarkF.getText().toString().trim());
                c.put("avatar",tempAvatar);c.put("avatarColor",tempAvatarColor);
            }catch(Exception ignored){}
            store.save();holder[0].dismiss();
            if(chatContactId!=null)showChat(chatContactId);else showList(type);
        });
        sheet.addView(save,svlp);
        if(exist!=null){
            TextView del=tv("删除"+(type.equals("customer")?"客户":"供应商"),15,RED);
            del.setGravity(Gravity.CENTER);del.setPadding(0,dp(16),0,dp(2));
            del.setOnClickListener(v->confirm("删除联系人","删除后该联系人不再显示，历史账单保留。",()->{
                JSONArray arr=new JSONArray();
                for(int i=0;i<store.contacts().length();i++){JSONObject c=store.contacts().optJSONObject(i);
                    if(c!=null&&!c.optString("id").equals(id))arr.put(c);}
                try{store.root.put("contacts",arr);}catch(Exception ignored){}
                store.save();holder[0].dismiss();chatContactId=null;showList(type);
            }));
            sheet.addView(del);
        }
        holder[0]=bottomSheet(sheet);
        refreshAvatarSheet();
    }
    GradientDrawable roundTop(int color,float radius){
        GradientDrawable d=new GradientDrawable();d.setColor(color);
        float r=dp(radius);
        d.setCornerRadii(new float[]{r,r,r,r,0,0,0,0});return d;
    }
    void refreshAvatarSheet(){
        if(avatarPreviewBox==null)return;
        avatarPreviewBox.removeAllViews();
        Bitmap bm=tempAvatar.isEmpty()?null:decodeB64(tempAvatar);
        if(bm!=null){
            ImageView iv=new ImageView(this);iv.setImageBitmap(bm);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            iv.setLayoutParams(new LinearLayout.LayoutParams(dp(72),dp(72)));roundClip(iv,6);
            avatarPreviewBox.addView(iv);
        }else{
            String nm=avatarSheetName==null||avatarSheetName.isEmpty()?"?":avatarSheetName.substring(0,1);
            TextView t=tvb(nm,30,Color.WHITE);t.setGravity(Gravity.CENTER);
            t.setBackground(round(tempAvatarColor,6));
            t.setLayoutParams(new LinearLayout.LayoutParams(dp(72),dp(72)));
            avatarPreviewBox.addView(t);
        }
        if(avatarRemoveBtn!=null)avatarRemoveBtn.setVisibility(tempAvatar.isEmpty()?View.GONE:View.VISIBLE);
        if(avatarColorBox!=null){
            avatarColorBox.removeAllViews();
            avatarColorBox.setVisibility(tempAvatar.isEmpty()?View.VISIBLE:View.GONE);
            for(int color:AVATAR_COLORS){
                FrameLayout dot=new FrameLayout(this);
                LinearLayout.LayoutParams dlp=new LinearLayout.LayoutParams(dp(34),dp(34));
                dlp.leftMargin=dp(5);dlp.rightMargin=dp(5);dot.setLayoutParams(dlp);
                View inner=new View(this);GradientDrawable gd=new GradientDrawable();
                gd.setShape(GradientDrawable.OVAL);gd.setColor(color);inner.setBackground(gd);
                dot.addView(inner,new FrameLayout.LayoutParams(dp(26),dp(26),Gravity.CENTER));
                if(color==tempAvatarColor){
                    View ring=new View(this);GradientDrawable rd=new GradientDrawable();
                    rd.setShape(GradientDrawable.OVAL);rd.setColor(0x00000000);
                    rd.setStroke(dp(2),GREEN);ring.setBackground(rd);
                    dot.addView(ring,new FrameLayout.LayoutParams(dp(33),dp(33),Gravity.CENTER));
                }
                dot.setOnClickListener(v->{tempAvatarColor=color;refreshAvatarSheet();});
                avatarColorBox.addView(dot);
            }
        }
    }
    String compressAvatar(Bitmap src){
        try{
            int side=Math.min(src.getWidth(),src.getHeight());
            Bitmap crop=Bitmap.createBitmap(src,(src.getWidth()-side)/2,(src.getHeight()-side)/2,side,side);
            Bitmap scaled=Bitmap.createScaledBitmap(crop,512,512,true);
            ByteArrayOutputStream o=new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG,85,o);
            return Base64.encodeToString(o.toByteArray(),Base64.NO_WRAP);
        }catch(Exception e){return "";}
    }
    Bitmap decodeUri(Uri uri,int maxPx){
        try{
            InputStream in=getContentResolver().openInputStream(uri);
            BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
            BitmapFactory.decodeStream(in,null,o);in.close();
            int sample=1;while(Math.max(o.outWidth,o.outHeight)/sample>maxPx*2)sample*=2;
            InputStream in2=getContentResolver().openInputStream(uri);
            BitmapFactory.Options o2=new BitmapFactory.Options();o2.inSampleSize=sample;
            Bitmap bm=BitmapFactory.decodeStream(in2,null,o2);in2.close();return bm;
        }catch(Exception e){return null;}
    }
    void launchCamera(int req){
        try{
            File f=new File(getCacheDir(),"cam_"+System.currentTimeMillis()+".jpg");
            cameraPath=f.getAbsolutePath();cameraReq=req;
            Uri uri=Uri.parse("content://com.lucian.bookkeeping.fileprovider/"+f.getName());
            Intent it=new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            it.putExtra(MediaStore.EXTRA_OUTPUT,uri);
            it.setClipData(ClipData.newRawUri("",uri));
            it.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(it,req);
        }catch(Exception e){toast("无法打开相机");}
    }
    // ---------- chat ----------
    void showChat(String contactId){
        chatContactId=contactId;
        JSONObject c=store.contact(contactId);if(c==null){showList(tab);return;}
        tab=c.optString("type","customer");
        LinearLayout root=col();root.setBackgroundColor(CHATBG);
        // top bar
        LinearLayout bar=row();bar.setBackgroundColor(CHATBG);
        bar.setPadding(dp(4),dp(4),dp(4),dp(4));
        bar.setLayoutParams(new LinearLayout.LayoutParams(-1,dp(56)));
        bar.addView(iconBtn(6,DARK,22,44,()->{chatContactId=null;chatPanel="";chatDraft="";
            showList(c.optString("type","customer"));}));
        LinearLayout mid=col();mid.setGravity(Gravity.CENTER);
        TextView title=tvb(displayName(c),17,DARK);title.setGravity(Gravity.CENTER);
        title.setSingleLine(true);title.setEllipsize(TextUtils.TruncateAt.END);mid.addView(title);
        int total=store.contactDayTotal(contactId,store.date());
        int probs=contactProblems(contactId,store.date());
        LinearLayout subRow=row();subRow.setGravity(Gravity.CENTER);
        subRow.addView(tv(dateLabel(store.date())+" · 当日 ¥"+total,11,GRAY));
        if(probs>0)subRow.addView(tv(" · "+probs+"处待核对",11,RED));
        mid.addView(subRow);
        bar.addView(mid,new LinearLayout.LayoutParams(0,-1,1));
        View menuBtn=iconBtn(7,DARK,24,44,null);
        menuBtn.setOnClickListener(v->showChatMenu(v,c,contactId));
        bar.addView(menuBtn);
        root.addView(bar);root.addView(hline(0xFFDCDCDC,0));
        if(!store.date().equals(Store.today())){
            LinearLayout yb=row();yb.setBackgroundColor(YELLOWBAR);
            yb.setPadding(dp(14),dp(8),dp(14),dp(8));
            yb.addView(tv("正在查看 "+store.date()+" 的记录",12,0xFFD97C06),
                new LinearLayout.LayoutParams(0,-2,1));
            TextView backToday=tvb("回到今天",12,GREEN);
            backToday.setOnClickListener(v->{try{store.settings().put("date",Store.today());}catch(Exception ignored){}
                store.save();showChat(contactId);});
            yb.addView(backToday);root.addView(yb);
        }
        // messages (current business date only)
        LinearLayout msgs=col();msgs.setPadding(dp(12),dp(6),dp(12),dp(12));
        List<JSONObject> mine=new ArrayList<>();
        for(int i=0;i<store.messages().length();i++){JSONObject m=store.messages().optJSONObject(i);
            if(m!=null&&m.optString("contactId").equals(contactId)&&m.optString("date").equals(store.date()))mine.add(m);}
        Collections.sort(mine,(a,b)->Long.compare(a.optLong("ts"),b.optLong("ts")));
        long prevTs=0;
        for(JSONObject m:mine){
            if(prevTs==0||m.optLong("ts")-prevTs>10*60*1000)msgs.addView(timeDivider(m.optLong("ts")));
            prevTs=m.optLong("ts");
            msgs.addView(messageView(m));
            JSONObject bill=store.billForMessage(m.optString("id"));
            if(bill!=null)msgs.addView(billCard(bill));
        }
        ScrollView sv=scroll(msgs);root.addView(sv);
        sv.post(()->sv.scrollTo(0,Math.max(0,msgs.getHeight())));
        root.addView(inputBar(contactId));
        if(chatPanel.equals("emoji"))root.addView(emojiPanel(contactId));
        else if(chatPanel.equals("plus"))root.addView(plusPanel(contactId));
        show(root);
    }
    View timeDivider(long ts){
        LinearLayout wrap=row();wrap.setGravity(Gravity.CENTER);wrap.setPadding(0,dp(10),0,dp(2));
        String label;
        Calendar c=Calendar.getInstance();c.setTimeInMillis(ts);Calendar now=Calendar.getInstance();
        if(c.get(Calendar.DAY_OF_YEAR)==now.get(Calendar.DAY_OF_YEAR)&&c.get(Calendar.YEAR)==now.get(Calendar.YEAR))
            label=new SimpleDateFormat("HH:mm",Locale.CHINA).format(new Date(ts));
        else label=new SimpleDateFormat("M月d日 HH:mm",Locale.CHINA).format(new Date(ts));
        TextView t=tv(label,12,Color.WHITE);t.setBackground(round(0x1A000000,4));
        t.setPadding(dp(7),dp(2),dp(7),dp(2));wrap.addView(t);return wrap;
    }
    void showChatMenu(View anchor,JSONObject c,String contactId){
        LinearLayout menu=col();menu.setBackground(round(Color.WHITE,12));
        menu.setPadding(dp(4),dp(6),dp(4),dp(6));menu.setElevation(dp(6));
        String editLabel=c.optString("type").equals("customer")?"编辑客户":"编辑供应商";
        String[] labels={"账单",editLabel,"清空记录"};
        PopupWindow[] holder=new PopupWindow[1];
        for(int i=0;i<labels.length;i++){
            final int idx=i;
            TextView item=tv(labels[i],15,i==2?RED:DARK);
            item.setPadding(dp(16),dp(12),dp(16),dp(12));
            item.setBackground(pressBg(Color.WHITE,PAGEBG,8));
            item.setOnClickListener(v->{holder[0].dismiss();
                if(idx==0)showContactBills(contactId);
                else if(idx==1)editContact(c.optString("type","customer"),contactId);
                else confirm("清空记录","清空与「"+displayName(c)+"」的全部聊天和账单记录？所有日期都会删除，联系人保留。不可恢复。",()->{
                    clearContactRecords(contactId);showChat(contactId);toast("已清空");});
            });
            menu.addView(item);
            if(i<labels.length-1)menu.addView(hline(LINE2,16));
        }
        PopupWindow pw=new PopupWindow(menu,dp(176),-2,true);
        pw.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        pw.setElevation(dp(8));holder[0]=pw;
        pw.showAsDropDown(anchor,-dp(124),dp(2));
    }
    LinearLayout inputBar(String contactId){
        LinearLayout wrap=col();wrap.setBackgroundColor(NAVBG);
        wrap.addView(hline(0xFFDCDCDC,0));
        // 本笔账的地区：香港 / 澳门，发送时标记到账单上（消息里写明地区则按写的）
        LinearLayout regionRow=row();regionRow.setPadding(dp(12),dp(8),dp(12),0);
        regionRow.addView(tv("本笔地区",13,GRAY2));
        for(String[] rg:new String[][]{{"hk","香港"},{"mo","澳门"}}){
            boolean sel=chatRegion.equals(rg[0]);
            TextView pill=tvb(rg[1],14,sel?Color.WHITE:DARK);
            pill.setGravity(Gravity.CENTER);
            pill.setBackground(pressBg(sel?(rg[0].equals("hk")?BLUEGRAY:ORANGE):Color.WHITE,
                sel?(rg[0].equals("hk")?BLUEGRAY:ORANGE):PAGEBG,14));
            pill.setPadding(dp(20),dp(6),dp(20),dp(6));
            LinearLayout.LayoutParams plp=new LinearLayout.LayoutParams(-2,-2);plp.leftMargin=dp(10);
            pill.setOnClickListener(v->{chatRegion=rg[0];
                try{store.settings().put("lastRegion",chatRegion);}catch(Exception ignored){}
                store.save();showChat(contactId);});
            regionRow.addView(pill,plp);
        }
        TextView regionHint=tv("消息里写香港/澳门也可",11,WEAK);
        regionHint.setPadding(dp(10),0,0,0);regionRow.addView(regionHint);
        wrap.addView(regionRow);
        LinearLayout in=row();in.setPadding(dp(8),dp(8),dp(8),dp(8));
        // voice / keyboard toggle
        FrameLayout voiceBtn=new FrameLayout(this);
        voiceBtn.setBackground(roundStroke(Color.TRANSPARENT,20,0xFF888888));
        voiceBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(40),dp(40)));
        voiceBtn.addView(new IconView(voiceMode?9:8,0xFF555555,1.7f),
            new FrameLayout.LayoutParams(dp(24),dp(24),Gravity.CENTER));
        voiceBtn.setOnClickListener(v->{voiceMode=!voiceMode;chatPanel="";showChat(contactId);});
        in.addView(voiceBtn);
        View gap1=new View(this);gap1.setLayoutParams(new LinearLayout.LayoutParams(dp(6),1));in.addView(gap1);
        TextView sendBtn=tvb("发送",15,Color.WHITE);sendBtn.setGravity(Gravity.CENTER);
        sendBtn.setBackground(pressBg(GREEN,0xFF06AD56,6));
        sendBtn.setPadding(dp(16),0,dp(16),0);
        sendBtn.setLayoutParams(new LinearLayout.LayoutParams(-2,dp(40)));
        FrameLayout plusBtn=new FrameLayout(this);
        plusBtn.setBackground(roundStroke(Color.TRANSPARENT,20,0xFF888888));
        plusBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(40),dp(40)));
        plusBtn.addView(new IconView(5,0xFF555555,1.7f),
            new FrameLayout.LayoutParams(dp(22),dp(22),Gravity.CENTER));
        plusBtn.setOnClickListener(v->{chatPanel=chatPanel.equals("plus")?"":"plus";showChat(contactId);});
        if(voiceMode){
            TextView hold=tvb("点按说话",16,DARK);hold.setGravity(Gravity.CENTER);
            hold.setBackground(pressBg(Color.WHITE,0xFFE4E4E4,6));
            hold.setLayoutParams(new LinearLayout.LayoutParams(0,dp(40),1));
            hold.setOnClickListener(v->startSpeech(contactId,hold));
            in.addView(hold);
        }else{
            EditText et=new EditText(this);
            et.setHint("发账目给 AI，如 请客户吃饭花了三百二");
            et.setTextSize(16);et.setTextColor(DARK);et.setHintTextColor(WEAK);
            et.setBackground(round(Color.WHITE,6));
            et.setPadding(dp(10),dp(9),dp(10),dp(9));
            et.setMinHeight(dp(40));et.setMaxHeight(dp(112));et.setMaxLines(5);
            et.setText(chatDraft);et.setSelection(chatDraft.length());
            et.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
            Runnable toggleSend=()->{
                boolean has=!et.getText().toString().trim().isEmpty();
                sendBtn.setVisibility(has?View.VISIBLE:View.GONE);
                plusBtn.setVisibility(has?View.GONE:View.VISIBLE);
            };
            et.addTextChangedListener(new TextWatcher(){
                public void afterTextChanged(Editable s){chatDraft=s.toString();toggleSend.run();}
                public void beforeTextChanged(CharSequence s,int a,int b,int c){}
                public void onTextChanged(CharSequence s,int a,int b,int c){}});
            in.addView(et);
            sendBtn.setOnClickListener(v->{
                String text=et.getText().toString().trim();
                if(text.isEmpty())return;
                chatDraft="";chatPanel="";
                sendMessage(contactId,text,null);
            });
            toggleSend.run();
        }
        View gap2=new View(this);gap2.setLayoutParams(new LinearLayout.LayoutParams(dp(6),1));in.addView(gap2);
        FrameLayout emojiBtn=new FrameLayout(this);
        emojiBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(40),dp(40)));
        emojiBtn.addView(new IconView(10,0xFF555555,1.7f),
            new FrameLayout.LayoutParams(dp(26),dp(26),Gravity.CENTER));
        emojiBtn.setOnClickListener(v->{chatPanel=chatPanel.equals("emoji")?"":"emoji";voiceMode=false;showChat(contactId);});
        in.addView(emojiBtn);
        View gap3=new View(this);gap3.setLayoutParams(new LinearLayout.LayoutParams(dp(6),1));in.addView(gap3);
        if(voiceMode){
            plusBtn.setVisibility(View.VISIBLE);
            sendBtn.setVisibility(View.GONE);
        }
        in.addView(plusBtn);in.addView(sendBtn);
        wrap.addView(in);
        wrap.setOnApplyWindowInsetsListener((v,insets)->{
            int bottom=insets.getSystemWindowInsetBottom();
            if(chatPanel.isEmpty())in.setPadding(dp(8),dp(8),dp(8),dp(8)+bottom);
            return insets;});
        return wrap;
    }
    View emojiPanel(String contactId){
        String[] emojis={"😀","😂","😊","😍","🤔","😅","😭","😡","👍","👎","🙏","👏","🎉","❤️","🔥","⭐",
            "💰","🧾","📦","🚚","🍎","🍚","☕","🎁","✅","❌","⚠️","📌","📅","🕐","💡","🤝"};
        GridLayout grid=new GridLayout(this);grid.setColumnCount(8);
        grid.setBackgroundColor(NAVBG);grid.setPadding(dp(12),dp(10),dp(12),dp(16));
        for(String e:emojis){
            TextView t=tv(e,26,DARK);t.setGravity(Gravity.CENTER);t.setPadding(0,dp(7),0,dp(7));
            t.setBackground(pressBg(0x00000000,0x14000000,8));
            t.setLayoutParams(new GridLayout.LayoutParams(
                GridLayout.spec(GridLayout.UNDEFINED,1f),GridLayout.spec(GridLayout.UNDEFINED,1f)));
            t.setOnClickListener(v->{chatDraft+=e;showChat(contactId);});
            grid.addView(t);
        }
        return grid;
    }
    View plusPanel(String contactId){
        GridLayout grid=new GridLayout(this);grid.setColumnCount(4);
        grid.setBackgroundColor(NAVBG);grid.setPadding(dp(16),dp(16),dp(16),dp(24));
        Object[][] cells={{11,"相册"},{12,"拍照"},{13,"文件"}};
        for(Object[] cell:cells){
            LinearLayout item=col();item.setGravity(Gravity.CENTER);
            FrameLayout box=new FrameLayout(this);box.setBackground(round(Color.WHITE,16));
            box.setLayoutParams(new LinearLayout.LayoutParams(dp(56),dp(56)));
            box.addView(new IconView((Integer)cell[0],0xFF555555,1.7f),
                new FrameLayout.LayoutParams(dp(28),dp(28),Gravity.CENTER));
            item.addView(box);
            TextView label=tv((String)cell[1],12,GRAY2);label.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams llp=new LinearLayout.LayoutParams(-2,-2);llp.topMargin=dp(7);
            item.addView(label,llp);
            item.setPadding(0,dp(4),0,dp(4));
            item.setLayoutParams(new GridLayout.LayoutParams(
                GridLayout.spec(GridLayout.UNDEFINED,1f),GridLayout.spec(GridLayout.UNDEFINED,1f)));
            String name=(String)cell[1];
            item.setOnClickListener(v->{
                chatPanel="";
                if(name.equals("相册")){Intent it=new Intent(Intent.ACTION_GET_CONTENT);it.setType("image/*");
                    startActivityForResult(it,1001);}
                else if(name.equals("拍照"))launchCamera(1002);
                else{Intent it=new Intent(Intent.ACTION_GET_CONTENT);it.setType("*/*");
                    startActivityForResult(it,1003);}
            });
            grid.addView(item);
        }
        return grid;
    }
    void startSpeech(String contactId,TextView hold){
        if(!SpeechRecognizer.isRecognitionAvailable(this)){toast("这台手机不支持语音识别");return;}
        if(checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},2001);return;
        }
        try{
            if(speech!=null)speech.destroy();
            speech=SpeechRecognizer.createSpeechRecognizer(this);
            hold.setText("正在听…");
            speech.setRecognitionListener(new RecognitionListener(){
                public void onResults(Bundle results){
                    ArrayList<String> list=results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    hold.setText("点按说话");
                    if(list!=null&&!list.isEmpty()&&!list.get(0).trim().isEmpty()){
                        chatDraft=(chatDraft+list.get(0)).trim();voiceMode=false;showChat(contactId);
                    }else toast("没听清，请再试一次");
                }
                public void onError(int error){hold.setText("点按说话");toast("语音识别失败，请再试一次");}
                public void onReadyForSpeech(Bundle p){}
                public void onBeginningOfSpeech(){}
                public void onRmsChanged(float r){}
                public void onBufferReceived(byte[] b){}
                public void onEndOfSpeech(){}
                public void onPartialResults(Bundle p){}
                public void onEvent(int t,Bundle p){}
            });
            Intent it=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            it.putExtra(RecognizerIntent.EXTRA_LANGUAGE,"zh-CN");
            speech.startListening(it);
        }catch(Exception e){toast("语音识别启动失败");}
    }
    public void onRequestPermissionsResult(int req,String[] perms,int[] results){
        super.onRequestPermissionsResult(req,perms,results);
        if(req==2001){
            if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)toast("已授权，再点一次说话");
            else toast("没有麦克风权限，无法语音输入");
        }
    }
    Bitmap decodeThumb(String path,int maxPx){
        try{
            BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
            BitmapFactory.decodeFile(path,o);
            int sample=1;while(Math.max(o.outWidth,o.outHeight)/sample>maxPx*2)sample*=2;
            BitmapFactory.Options o2=new BitmapFactory.Options();o2.inSampleSize=sample;
            return BitmapFactory.decodeFile(path,o2);
        }catch(Exception e){return null;}
    }
    View messageView(JSONObject m){
        if(m.optBoolean("recalled")){
            LinearLayout wrap=row();wrap.setGravity(Gravity.CENTER);wrap.setPadding(0,dp(6),0,dp(6));
            TextView t=tv("你撤回了一条消息",12,GRAY);t.setBackground(round(0x14000000,4));
            t.setPadding(dp(8),dp(3),dp(8),dp(3));wrap.addView(t);return wrap;
        }
        LinearLayout wrap=row();wrap.setGravity(Gravity.END|Gravity.TOP);
        wrap.setPadding(0,dp(6),0,dp(6));
        LinearLayout content=col();content.setGravity(Gravity.END);
        String img=m.optString("image");
        if(!img.isEmpty()){
            Bitmap bm=decodeThumb(img,540);
            if(bm!=null){ImageView iv=new ImageView(this);iv.setImageBitmap(bm);
                int maxW=(int)(screenW()*0.62f);
                int w=Math.min(maxW,dp(220));
                int h=(int)(w*(float)bm.getHeight()/Math.max(1,bm.getWidth()));
                iv.setLayoutParams(new LinearLayout.LayoutParams(w,Math.min(h,dp(300))));
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);roundClip(iv,8);
                content.addView(iv);}
        }
        if(!m.optString("text").isEmpty()){
            TextView bubble=tv(m.optString("text"),16,DARK);
            bubble.setBackground(round(BUBBLE,8));
            bubble.setPadding(dp(12),dp(10),dp(12),dp(10));
            bubble.setMaxWidth((int)(screenW()*0.72f));
            LinearLayout.LayoutParams blp=new LinearLayout.LayoutParams(-2,-2);
            if(!img.isEmpty())blp.topMargin=dp(6);
            content.addView(bubble,blp);
        }
        wrap.addView(content);
        View av=selfAvatar(40);
        LinearLayout.LayoutParams alp=new LinearLayout.LayoutParams(dp(40),dp(40));alp.leftMargin=dp(10);
        wrap.addView(av,alp);
        content.setOnLongClickListener(v->{showRecallSheet(m);return true;});
        return wrap;
    }
    void showRecallSheet(JSONObject m){
        LinearLayout sheet=col();sheet.setBackground(roundTop(NAVBG,16));
        sheet.setPadding(dp(12),dp(12),dp(12),dp(20));
        Dialog[] holder=new Dialog[1];
        TextView recall=tv("撤销",16,RED);recall.setGravity(Gravity.CENTER);
        recall.setBackground(pressBg(Color.WHITE,PAGEBG,12));recall.setPadding(0,dp(15),0,dp(15));
        recall.setOnClickListener(v->{holder[0].dismiss();
            try{m.put("recalled",true);}catch(Exception ignored){}
            JSONObject bill=store.billForMessage(m.optString("id"));
            if(bill!=null)try{bill.put("void",true);}catch(Exception ignored){}
            store.save();showChat(chatContactId);toast("已撤销，对应账单已作废");});
        sheet.addView(recall);
        TextView cancel=tv("取消",16,DARK);cancel.setGravity(Gravity.CENTER);
        cancel.setBackground(pressBg(Color.WHITE,PAGEBG,12));cancel.setPadding(0,dp(15),0,dp(15));
        LinearLayout.LayoutParams clp=new LinearLayout.LayoutParams(-1,-2);clp.topMargin=dp(8);
        cancel.setOnClickListener(v->holder[0].dismiss());
        sheet.addView(cancel,clp);
        holder[0]=bottomSheet(sheet);
    }
    JSONObject newMessageBill(String contactId,String text,String imagePath){
        JSONObject m=new JSONObject(),bill=new JSONObject();
        try{
            m.put("id",Store.uid());m.put("contactId",contactId);m.put("date",store.date());
            m.put("text",text);m.put("image",imagePath==null?"":imagePath);m.put("ts",System.currentTimeMillis());
            store.messages().put(m);
            bill.put("id",Store.uid());bill.put("messageId",m.optString("id"));bill.put("contactId",contactId);
            bill.put("date",store.date());bill.put("region",detectRegion(text,chatRegion));
            bill.put("items",new JSONArray());bill.put("issues",new JSONArray());
            bill.put("void",false);bill.put("recognizing",true);
            store.bills().put(bill);
        }catch(Exception ignored){}
        store.save();
        return bill;
    }
    JSONObject messageById(String id){
        for(int i=0;i<store.messages().length();i++){JSONObject m=store.messages().optJSONObject(i);
            if(m!=null&&m.optString("id").equals(id))return m;}
        return null;
    }
    void sendMessage(String contactId,String text,String imagePath){
        JSONObject bill=newMessageBill(contactId,text,imagePath);
        showChat(contactId);
        recognize(bill,messageById(bill.optString("messageId")));
    }
    void sendUnsupportedFile(String contactId,String fileName){
        JSONObject bill=newMessageBill(contactId,"[文件] "+fileName,null);
        finishBill(bill,null,"这个文件类型不支持识别，未计入。支持图片和文本文件。");
        showChat(contactId);
    }
    String productsDesc(){
        if(store.products().length()==0)return "";
        StringBuilder sb=new StringBuilder();
        for(int i=0;i<store.products().length();i++){JSONObject p=store.products().optJSONObject(i);if(p==null)continue;
            sb.append("- ").append(p.optString("name"));
            String zodiacAlias="马羊猴鸡狗猪鼠牛虎兔龙蛇"; // A 从马开始
            int zi=zodiacAlias.indexOf(p.optString("name"));
            if(p.optString("kind").equals("package")&&p.optString("name").length()==1&&zi>=0)
                sb.append("（别名").append((char)('A'+zi)).append("，用户写别名时product填生肖名）");
            sb.append(p.optString("kind").equals("package")?"（套餐":"（单个产品");
            if(p.optString("kind").equals("package")){
                JSONArray inc=p.optJSONArray("includes");List<String> names=new ArrayList<>();
                if(inc!=null)for(int j=0;j<inc.length();j++){JSONObject ip=store.product(inc.optString(j));if(ip!=null)names.add(ip.optString("name"));}
                sb.append("，包含：").append(String.join("、",names)).append("，共").append(names.size()).append("个产品");
            }
            sb.append("）\n");
        }
        return sb.toString();
    }
    String imageB64(String path){
        try{
            Bitmap bm=decodeThumb(path,1280);if(bm==null)return "";
            ByteArrayOutputStream o=new ByteArrayOutputStream();bm.compress(Bitmap.CompressFormat.JPEG,80,o);
            return Base64.encodeToString(o.toByteArray(),Base64.NO_WRAP);
        }catch(Exception e){return "";}
    }
    void recognize(JSONObject bill,JSONObject m){
        if(m==null)return;
        // 补充说明：原消息 + 全部补充一起再发给 AI 重新出账
        StringBuilder text=new StringBuilder(m.optString("text"));
        JSONArray supps=bill.optJSONArray("supplements");
        if(supps!=null)for(int i=0;i<supps.length();i++)
            text.append("\n补充说明：").append(supps.optString(i));
        // 重新出账失败时恢复原账单，不让补充把原账弄丢
        JSONArray oldItems=bill.optJSONArray("items");
        String backup=(supps!=null&&supps.length()>0&&oldItems!=null&&oldItems.length()>0)
            ?bill.toString():null;
        JSONObject st=store.settings();
        String base=st.optString("baseUrl"),key=st.optString("apiKey"),model=st.optString("model");
        if(model.isEmpty()||base.isEmpty()){
            if(backup!=null)restoreBill(bill,backup,"还没有设置大模型，已保留原账单。");
            else finishBill(bill,null,"还没有设置大模型，请到「设置 → 大模型」填写接口地址和模型名后点卡片重试。");
            return;
        }
        String b64=m.optString("image").isEmpty()?"":imageB64(m.optString("image"));
        Ai.recognize(base,key,model,text.toString(),b64,productsDesc(),store.date(),new Ai.Cb(){
            public void ok(JSONObject r){runOnUiThread(()->finishBill(bill,r,null));}
            public void err(String msg){runOnUiThread(()->{
                if(backup!=null)restoreBill(bill,backup,"补充重新识别失败，已保留原账单："+msg);
                else finishBill(bill,null,"识别失败："+msg+"。点重试再试一次。");});}
        });
    }
    void restoreBill(JSONObject bill,String backupJson,String toastMsg){
        try{
            JSONObject old=new JSONObject(backupJson);
            bill.put("items",old.optJSONArray("items"));
            bill.put("issues",old.optJSONArray("issues"));
            bill.put("recognizing",false);
        }catch(Exception ignored){}
        store.save();
        if(chatContactId!=null&&chatContactId.equals(bill.optString("contactId")))
            showChat(chatContactId);
        toast(toastMsg);
    }
    // 对一张账单补充说明：原消息 + 补充说明再发一次给 AI 重新出账
    void supplementBill(JSONObject bill){
        JSONObject m=messageById(bill.optString("messageId"));
        LinearLayout sheet=col();sheet.setBackground(roundTop(Color.WHITE,16));
        sheet.setPadding(dp(20),dp(16),dp(20),dp(20));
        Dialog[] holder=new Dialog[1];
        TextView title=tvb("补充说明",17,DARK);title.setGravity(Gravity.CENTER);
        sheet.addView(title);
        TextView desc=tv("补充后会把原消息和补充说明一起再发给 AI，重新出一张账（原账单被新账替换，失败则保留原账）。",13,GRAY2);
        desc.setPadding(0,dp(8),0,dp(10));sheet.addView(desc);
        if(m!=null&&!m.optString("text").isEmpty()){
            TextView orig=tv("原消息："+m.optString("text"),13,GRAY2);
            orig.setBackground(round(PAGEBG,8));orig.setPadding(dp(10),dp(8),dp(10),dp(8));
            sheet.addView(orig);
        }
        JSONArray supps=bill.optJSONArray("supplements");
        if(supps!=null&&supps.length()>0){
            StringBuilder sb=new StringBuilder();
            for(int i=0;i<supps.length();i++){
                if(i>0)sb.append("\n");
                sb.append("已补充").append(i+1).append("：").append(supps.optString(i));
            }
            TextView prev=tv(sb.toString(),13,GRAY2);
            prev.setBackground(round(0xFFFFF8E6,8));prev.setPadding(dp(10),dp(8),dp(10),dp(8));
            LinearLayout.LayoutParams plp=new LinearLayout.LayoutParams(-1,-2);plp.topMargin=dp(8);
            sheet.addView(prev,plp);
        }
        EditText et=new EditText(this);
        et.setHint("如：刚才那个是澳门的；马的价格改成30；再加一个羊20");
        et.setTextSize(15);et.setTextColor(DARK);et.setHintTextColor(WEAK);
        et.setBackground(round(PAGEBG,8));et.setPadding(dp(12),dp(10),dp(12),dp(10));
        et.setMinLines(3);et.setGravity(Gravity.TOP);
        LinearLayout.LayoutParams elp=new LinearLayout.LayoutParams(-1,-2);elp.topMargin=dp(12);
        sheet.addView(et,elp);
        LinearLayout btns=row();
        LinearLayout.LayoutParams blp=new LinearLayout.LayoutParams(-1,-2);blp.topMargin=dp(16);
        TextView cancel=grayBtn("取消",DARK);
        cancel.setOnClickListener(v->holder[0].dismiss());
        btns.addView(cancel,new LinearLayout.LayoutParams(0,-2,1));
        View sp=new View(this);sp.setLayoutParams(new LinearLayout.LayoutParams(dp(12),1));
        btns.addView(sp);
        TextView sure=tvb("重新出账",16,Color.WHITE);sure.setGravity(Gravity.CENTER);
        sure.setBackground(pressBg(GREEN,0xFF06AD56,12));sure.setPadding(dp(16),dp(13),dp(16),dp(13));
        sure.setOnClickListener(v->{
            String supp=et.getText().toString().trim();
            if(supp.isEmpty()){toast("先写补充说明");return;}
            holder[0].dismiss();
            try{
                JSONArray arr=bill.optJSONArray("supplements");
                if(arr==null){arr=new JSONArray();bill.put("supplements",arr);}
                arr.put(supp);
                // 补充里写明地区则按补充改地区
                bill.put("region",detectRegion(supp,bill.optString("region")));
                bill.put("recognizing",true);
            }catch(Exception ignored){}
            store.save();
            chatContactId=bill.optString("contactId");
            showChat(chatContactId);
            recognize(bill,messageById(bill.optString("messageId")));
        });
        btns.addView(sure,new LinearLayout.LayoutParams(0,-2,1));
        sheet.addView(btns,blp);
        holder[0]=bottomSheet(sheet);
        et.requestFocus();
    }
    // 套餐：报价是套餐内每个产品的单价，总价=单价×包含产品数量。
    // 套餐内每个产品的价格在账单里快照保存，与单独记该产品的价格互不影响；
    // 之后改/删产品设置也不影响已记账单的展开明细。
    JSONObject makeBillItem(String name,int unitPrice,String problem)throws Exception{
        JSONObject item=new JSONObject();item.put("name",name);item.put("problem",problem);
        JSONObject prod=store.productByName(name);
        if(prod!=null)item.put("productId",prod.optString("id"));
        if(prod!=null&&prod.optString("kind").equals("package")){
            JSONArray inc=prod.optJSONArray("includes");JSONArray snap=new JSONArray();
            if(inc!=null)for(int j=0;j<inc.length();j++){JSONObject ip=store.product(inc.optString(j));
                if(ip!=null){JSONObject o=new JSONObject();o.put("name",ip.optString("name"));
                    o.put("productId",ip.optString("id"));o.put("amount",unitPrice);snap.put(o);}}
            if(snap.length()>0){
                item.put("kind","package");item.put("unitPrice",unitPrice);
                item.put("count",snap.length());item.put("amount",unitPrice*snap.length());
                item.put("includes",snap);return item;
            }
        }
        item.put("amount",unitPrice);return item;
    }
    // 账单三列表格的「计算」列：套餐写 产品个数*单价（如 5*35），
    // 独特产品写 单价*数量（如 35*-2），数量为 1 的写「—」不显示数量。
    // 套餐涉及套餐内的独特产品时套餐行计算列写「—」，公式在展开的具体产品行里。
    String itemCalcText(JSONObject it,String region){
        if(it.has("unitPrice")){
            int count=it.optInt("count",1);
            if(store.showSpecialQty(it,region))return count+"*"+it.optInt("unitPrice")+"*"+store.specialQty();
            if(store.involvesSpecial(it,region))return "—";
            if(count>1)return count+"*"+it.optInt("unitPrice");
            return "—";
        }
        if(store.showSpecialQty(it,region))return it.optInt("amount")+"*"+store.specialQty();
        return "—";
    }
    LinearLayout billTableRow(String name,String calc,String amount,int color,
            boolean bold,float size,boolean indent,int bg){
        LinearLayout r=row();
        r.setPadding(dp(indent?18:6),dp(5),dp(6),dp(5));
        if(bg!=0)r.setBackground(round(bg,4));
        TextView nm=bold?tvb(name,size,color):tv(name,size,color);
        nm.setSingleLine(true);nm.setEllipsize(TextUtils.TruncateAt.END);
        r.addView(nm,new LinearLayout.LayoutParams(0,-2,1));
        TextView ca=tv(calc,size-1,color);ca.setGravity(Gravity.END);ca.setSingleLine(true);
        r.addView(ca,new LinearLayout.LayoutParams(dp(82),-2));
        TextView am=bold?tvb(amount,size,color):tv(amount,size,color);
        am.setGravity(Gravity.END);am.setSingleLine(true);
        r.addView(am,new LinearLayout.LayoutParams(dp(72),-2));
        return r;
    }
    // 展开套餐里的具体产品（只在涉及独特产品时调用）
    void addPackageSubRows(LinearLayout parent,JSONObject it,String region,int baseColor,float size,boolean allowGreen){
        JSONArray snap=it.optJSONArray("includes");if(snap==null)return;
        for(int x=0;x<snap.length();x++){JSONObject o=snap.optJSONObject(x);if(o==null)continue;
            boolean affected=store.specialQty()!=1
                &&(store.isSpecialItem(it,region)||store.isSpecialIncluded(o,region));
            boolean green=affected&&allowGreen;
            parent.addView(billTableRow(o.optString("name"),
                affected?o.optInt("amount")+"*"+store.specialQty():"—",
                "¥"+(o.optInt("amount")*(affected?store.specialQty():1)),
                green?DARKGREEN:baseColor,false,size,true,green?LIGHTGREEN:0));
        }
    }
    void finishBill(JSONObject bill,JSONObject r,String failReason){
        try{
            bill.put("recognizing",false);
            JSONArray items=new JSONArray(),issues=new JSONArray();
            if(failReason!=null){
                JSONObject is=new JSONObject();is.put("label","识别");is.put("reason",failReason);
                is.put("retry",!failReason.contains("不支持识别"));issues.put(is);
            }else{
                boolean hasProducts=store.products().length()>0;
                JSONArray ri=r.optJSONArray("items");
                if(ri!=null)for(int i=0;i<ri.length();i++){JSONObject it=ri.optJSONObject(i);if(it==null)continue;
                    String name=it.optString("product").trim();
                    Integer amount=it.isNull("amount")?null:it.optInt("amount");
                    if(hasProducts&&store.productByName(name)==null){
                        JSONObject is=new JSONObject();is.put("label",name.isEmpty()?"未识别内容":name);
                        if(amount!=null)is.put("amount",amount);
                        is.put("reason","「"+name+"」不在产品列表，未计入。点修改选择已有产品。");issues.put(is);continue;
                    }
                    String problem="";
                    if(it.optBoolean("uncertain"))problem=it.optString("reason","识别不确定，请核对");
                    if(amount==null)problem=(problem.isEmpty()?"":problem+"；")+"缺金额，请点修改填写";
                    items.put(makeBillItem(name,amount==null?0:Math.abs(amount),problem));
                }
                JSONArray rs=r.optJSONArray("issues");
                if(rs!=null)for(int i=0;i<rs.length();i++){JSONObject is=rs.optJSONObject(i);if(is==null)continue;
                    JSONObject o=new JSONObject();o.put("label",is.optString("label","未识别内容"));
                    if(!is.isNull("amount"))o.put("amount",Math.abs(is.optInt("amount")));
                    o.put("reason",is.optString("reason","没识别清楚，未计入"));issues.put(o);
                }
                if(items.length()==0&&issues.length()==0){
                    JSONObject is=new JSONObject();is.put("label","识别");
                    is.put("reason","没有识别出账目，请点修改手动补齐或作废。");issues.put(is);
                }
            }
            bill.put("items",items);bill.put("issues",issues);
        }catch(Exception ignored){}
        store.save();
        if(chatContactId!=null&&chatContactId.equals(bill.optString("contactId")))showChat(chatContactId);
    }
    // ---------- bill card ----------
    View billCard(JSONObject bill){
        boolean isVoid=bill.optBoolean("void");
        LinearLayout wrap=row();wrap.setGravity(Gravity.START|Gravity.TOP);
        wrap.setPadding(0,dp(6),0,dp(6));
        wrap.addView(billAvatar(40));
        LinearLayout card=col();
        card.setBackground(round(isVoid?0xFFF0F0F0:Color.WHITE,8));
        card.setPadding(dp(14),dp(12),dp(14),dp(12));card.setElevation(dp(1));
        int cardW=Math.min(dp(310),screenW()-dp(12+40+10+24));
        LinearLayout.LayoutParams clp=new LinearLayout.LayoutParams(cardW,-2);clp.leftMargin=dp(10);
        String region=bill.optString("region");
        LinearLayout tagRow=row();tagRow.setPadding(dp(6),0,0,dp(6));
        tagRow.addView(regionTag(region));
        card.addView(tagRow);
        if(bill.optBoolean("recognizing")){
            LinearLayout r=row();
            ProgressBar pb=new ProgressBar(this);
            pb.setIndeterminateTintList(ColorStateList.valueOf(GREEN));
            pb.setLayoutParams(new LinearLayout.LayoutParams(dp(20),dp(20)));
            r.addView(pb);
            TextView t=tv("识别中…",14,GRAY2);t.setPadding(dp(10),0,0,0);r.addView(t);
            card.addView(r);
        }else{
            JSONArray items=bill.optJSONArray("items");
            if(items!=null&&items.length()>0)
                card.addView(billTableRow("产品","计算","金额",GRAY,false,12,false,0));
            if(items!=null)for(int i=0;i<items.length();i++){JSONObject it=items.optJSONObject(i);if(it==null)continue;
                boolean problem=!it.optString("problem").isEmpty();
                boolean special=!isVoid&&!problem&&store.showSpecialQty(it,region);
                int colr=isVoid?GRAY:(problem?RED:(special?DARKGREEN:DARK));
                int bg=(problem&&!isVoid)?LIGHTRED:(special?LIGHTGREEN:0);
                boolean pkg=it.has("unitPrice");
                card.addView(billTableRow(it.optString("name"),itemCalcText(it,region),
                    "¥"+store.effectiveAmount(it,region),colr,pkg,15,false,bg));
                // 涉及该地区独特产品才展开套餐里的具体产品
                if(store.involvesSpecial(it,region))
                    addPackageSubRows(card,it,region,isVoid?GRAY:(problem?RED:GRAY2),14,!isVoid&&!problem);
            }
            LinearLayout.LayoutParams dlp=new LinearLayout.LayoutParams(-1,Math.max(1,dp(0.6f)));
            dlp.topMargin=dp(6);dlp.leftMargin=dp(6);dlp.rightMargin=dp(6);
            View div=new View(this);div.setBackgroundColor(LINE2);div.setLayoutParams(dlp);card.addView(div);
            card.addView(billTableRow("总数","","¥"+store.billTotal(bill),
                isVoid?GRAY:DARK,true,15,false,0));
            if(isVoid){
                TextView vd=tv("已作废",11,GRAY);vd.setBackground(round(0xFFE4E4E4,4));
                vd.setPadding(dp(6),dp(2),dp(6),dp(2));
                LinearLayout vr=row();vr.setPadding(dp(6),dp(4),0,0);vr.addView(vd);card.addView(vr);
            }else{
                if(items!=null)for(int i=0;i<items.length();i++){JSONObject it=items.optJSONObject(i);
                    if(it!=null&&!it.optString("problem").isEmpty()){
                        TextView p=tv("「"+it.optString("name")+"」"+it.optString("problem"),12,RED);
                        p.setPadding(dp(6),dp(4),dp(6),0);card.addView(p);}}
                JSONArray issues=bill.optJSONArray("issues");
                boolean hasRetry=false;
                if(issues!=null)for(int i=0;i<issues.length();i++){JSONObject is=issues.optJSONObject(i);if(is==null)continue;
                    if(is.optBoolean("retry"))hasRetry=true;
                    TextView p=tv(is.optString("reason"),12,RED);
                    p.setPadding(dp(6),dp(4),dp(6),0);card.addView(p);}
                JSONArray supps=bill.optJSONArray("supplements");
                if(supps!=null)for(int i=0;i<supps.length();i++){
                    TextView p=tv("补充："+supps.optString(i),12,0xFFD97C06);
                    p.setPadding(dp(6),dp(4),dp(6),0);card.addView(p);}
                LinearLayout ops=row();ops.setGravity(Gravity.END);
                ops.setPadding(0,dp(6),0,0);
                if(hasRetry){
                    TextView retry=tv("重试",12,GREEN);retry.setPadding(dp(10),dp(4),dp(2),dp(4));
                    retry.setOnClickListener(v->{
                        JSONObject m=messageById(bill.optString("messageId"));
                        if(m!=null){try{bill.put("recognizing",true);}catch(Exception ignored){}
                            store.save();showChat(chatContactId);recognize(bill,m);}});
                    ops.addView(retry);
                }
                TextView suppBtn=tv("补充",12,GREEN);suppBtn.setPadding(dp(10),dp(4),dp(2),dp(4));
                suppBtn.setOnClickListener(v->supplementBill(bill));
                ops.addView(suppBtn);
                TextView edit=tv("修改",12,GRAY);edit.setPadding(dp(10),dp(4),dp(2),dp(4));
                edit.setOnClickListener(v->editBill(bill.optString("id")));
                ops.addView(edit);
                TextView vd=tv("作废",12,GRAY);vd.setPadding(dp(10),dp(4),dp(2),dp(4));
                vd.setOnClickListener(v->confirm("作废这张账","作废后不计入总账单，不能再修改。",()->{
                    try{bill.put("void",true);}catch(Exception ignored){}store.save();
                    if(chatContactId!=null)showChat(chatContactId);}));
                ops.addView(vd);
                card.addView(ops);
            }
        }
        wrap.addView(card,clp);
        return wrap;
    }
    void clearContactRecords(String contactId){
        JSONArray ms=new JSONArray(),bs=new JSONArray();
        for(int i=0;i<store.messages().length();i++){JSONObject m=store.messages().optJSONObject(i);
            if(m!=null&&!m.optString("contactId").equals(contactId))ms.put(m);}
        for(int i=0;i<store.bills().length();i++){JSONObject b=store.bills().optJSONObject(i);
            if(b!=null&&!b.optString("contactId").equals(contactId))bs.put(b);}
        try{store.root.put("messages",ms);store.root.put("bills",bs);}catch(Exception ignored){}
        store.save();
    }
    void showContactBills(String contactId){
        JSONObject c=store.contact(contactId);
        LinearLayout root=col();root.setBackgroundColor(CHATBG);
        LinearLayout bar=row();bar.setBackgroundColor(CHATBG);bar.setPadding(dp(4),dp(4),dp(8),dp(4));
        bar.setLayoutParams(new LinearLayout.LayoutParams(-1,dp(56)));
        bar.addView(iconBtn(6,DARK,22,44,()->showChat(contactId)));
        LinearLayout mid=col();mid.setGravity(Gravity.CENTER);
        TextView t=tvb((c==null?"":displayName(c))+" · 账单",17,DARK);t.setGravity(Gravity.CENTER);mid.addView(t);
        TextView s=tv(dateLabel(store.date())+" · 当日 ¥"+store.contactDayTotal(contactId,store.date()),11,GRAY);
        s.setGravity(Gravity.CENTER);mid.addView(s);
        bar.addView(mid,new LinearLayout.LayoutParams(0,-1,1));
        View spacer=new View(this);spacer.setLayoutParams(new LinearLayout.LayoutParams(dp(44),1));bar.addView(spacer);
        root.addView(bar);root.addView(hline(0xFFDCDCDC,0));
        LinearLayout list=col();list.setPadding(dp(12),dp(6),dp(12),dp(12));
        boolean any=false;
        for(int i=0;i<store.bills().length();i++){JSONObject b=store.bills().optJSONObject(i);
            if(b!=null&&b.optString("contactId").equals(contactId)&&b.optString("date").equals(store.date())){
                any=true;list.addView(billCard(b));}}
        if(!any){TextView e=tv("当天暂无账单",14,GRAY);e.setGravity(Gravity.CENTER);e.setPadding(0,dp(50),0,0);list.addView(e);}
        root.addView(scroll(list));show(root);
    }
    // ---------- edit bill sheet ----------
    void removeFromArray(JSONArray arr,JSONObject obj){
        for(int i=0;i<arr.length();i++)if(arr.optJSONObject(i)==obj){arr.remove(i);return;}
    }
    EditText priceInput(String value,boolean problem){
        EditText e=new EditText(this);e.setHint("价格");e.setTextSize(15);
        e.setTextColor(problem?RED:DARK);e.setHintTextColor(WEAK);
        e.setInputType(InputType.TYPE_CLASS_NUMBER);e.setGravity(Gravity.END);
        e.setBackground(round(Color.WHITE,6));e.setPadding(dp(8),dp(7),dp(8),dp(7));
        e.setText(value);e.setLayoutParams(new LinearLayout.LayoutParams(dp(96),-2));return e;
    }
    void editBill(String billId){
        JSONObject bill=store.bill(billId);if(bill==null||bill.optBoolean("void"))return;
        LinearLayout sheet=col();sheet.setBackground(roundTop(Color.WHITE,16));
        sheet.setPadding(dp(20),dp(14),dp(20),dp(24));
        Dialog[] holder=new Dialog[1];
        LinearLayout head=row();
        head.addView(tv("",17,DARK),new LinearLayout.LayoutParams(dp(36),-2));
        TextView title=tvb("修改账单",17,DARK);title.setGravity(Gravity.CENTER);
        head.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        FrameLayout close=new FrameLayout(this);close.setBackground(round(0xFFF0F0F0,18));
        close.setLayoutParams(new LinearLayout.LayoutParams(dp(36),dp(36)));
        close.addView(new IconView(14,0xFF666666,1.8f),new FrameLayout.LayoutParams(dp(16),dp(16),Gravity.CENTER));
        close.setOnClickListener(v->holder[0].dismiss());
        head.addView(close);sheet.addView(head);
        LinearLayout body=col();body.setPadding(0,dp(10),0,0);
        String[] editRegion={bill.optString("region")};
        Runnable[] updRef=new Runnable[1];
        LinearLayout regionRow=row();regionRow.setPadding(dp(8),dp(2),dp(8),dp(10));
        regionRow.addView(tv("地区",15,DARK));
        TextView[] regionPills=new TextView[2];
        String[][] regionOpts={{"hk","香港"},{"mo","澳门"}};
        Runnable paintRegion=()->{
            for(int i=0;i<2;i++){boolean sel=editRegion[0].equals(regionOpts[i][0]);
                regionPills[i].setTextColor(sel?Color.WHITE:DARK);
                regionPills[i].setBackground(round(sel?(i==0?BLUEGRAY:ORANGE):PAGEBG,14));}
        };
        for(int i=0;i<2;i++){final int idx=i;
            TextView pill=tvb(regionOpts[i][1],14,DARK);pill.setGravity(Gravity.CENTER);
            pill.setPadding(dp(22),dp(7),dp(22),dp(7));
            LinearLayout.LayoutParams plp=new LinearLayout.LayoutParams(-2,-2);plp.leftMargin=dp(10);
            pill.setOnClickListener(v->{editRegion[0]=regionOpts[idx][0];paintRegion.run();
                if(updRef[0]!=null)updRef[0].run();});
            regionPills[i]=pill;regionRow.addView(pill,plp);
        }
        paintRegion.run();
        if(editRegion[0].isEmpty()){
            TextView un=tv("未标记，点选补上",12,RED);un.setPadding(dp(10),0,0,0);regionRow.addView(un);}
        body.addView(regionRow);
        List<JSONObject> itemRefs=new ArrayList<>();List<EditText> priceInputs=new ArrayList<>();
        JSONArray items=bill.optJSONArray("items");
        if(items!=null)for(int i=0;i<items.length();i++){JSONObject it=items.optJSONObject(i);if(it==null)continue;
            boolean problem=!it.optString("problem").isEmpty();
            boolean special=!problem&&store.involvesSpecial(it,editRegion[0]);
            LinearLayout r=row();r.setPadding(dp(8),dp(7),dp(8),dp(7));
            if(problem)r.setBackground(round(LIGHTRED,6));
            else if(special)r.setBackground(round(LIGHTGREEN,6));
            String editLabel=it.optString("name")
                +(it.has("unitPrice")&&it.optInt("count",1)>1?"（套餐×"+it.optInt("count")+"）":"")
                +(special?(store.showSpecialQty(it,editRegion[0])?"（独特×":"（含独特×")+store.specialQty()+"）":"");
            int editColr=problem?RED:(special?DARKGREEN:DARK);
            r.addView(tv(editLabel,15,editColr),new LinearLayout.LayoutParams(0,-2,1));
            r.addView(tv("¥",15,editColr));
            EditText price=priceInput(String.valueOf(
                it.has("unitPrice")?it.optInt("unitPrice"):it.optInt("amount")),problem);
            r.addView(price);itemRefs.add(it);priceInputs.add(price);
            if(problem){
                TextView del=tv("删除该条",13,RED);del.setPadding(dp(10),dp(6),dp(2),dp(6));
                del.setOnClickListener(v->{removeFromArray(items,it);store.save();
                    holder[0].dismiss();editBill(billId);});
                r.addView(del);
            }
            body.addView(r);
            if(problem){TextView p=tv(it.optString("problem"),12,RED);
                p.setPadding(dp(8),0,0,dp(6));body.addView(p);}
        }
        List<String> productNames=new ArrayList<>();productNames.add("选择产品");
        for(int i=0;i<store.products().length();i++){JSONObject p=store.products().optJSONObject(i);
            if(p!=null)productNames.add(p.optString("name"));}
        List<JSONObject> issueRefs=new ArrayList<>();List<Spinner> issueSpinners=new ArrayList<>();
        List<EditText> issuePrices=new ArrayList<>();List<EditText> issueNames=new ArrayList<>();
        JSONArray issues=bill.optJSONArray("issues");
        if(issues!=null)for(int i=0;i<issues.length();i++){JSONObject is=issues.optJSONObject(i);
            if(is==null||is.optBoolean("retry"))continue;
            TextView p=tv(is.optString("reason"),12,RED);p.setPadding(dp(8),dp(10),dp(8),dp(4));body.addView(p);
            LinearLayout r=row();r.setPadding(dp(8),dp(7),dp(8),dp(7));r.setBackground(round(LIGHTRED,6));
            if(store.products().length()>0){
                Spinner sp=new Spinner(this);
                sp.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,productNames));
                r.addView(sp,new LinearLayout.LayoutParams(0,-2,1));
                issueSpinners.add(sp);issueNames.add(null);
            }else{
                EditText nm=input("产品名");nm.setText(is.optString("label"));nm.setTextSize(15);
                r.addView(nm,new LinearLayout.LayoutParams(0,-2,1));
                issueSpinners.add(null);issueNames.add(nm);
            }
            r.addView(tv("¥",15,RED));
            EditText price=priceInput(is.has("amount")?String.valueOf(is.optInt("amount")):"",true);
            r.addView(price);
            TextView del=tv("删除",13,RED);del.setPadding(dp(10),dp(6),dp(2),dp(6));
            del.setOnClickListener(v->{removeFromArray(issues,is);store.save();
                holder[0].dismiss();editBill(billId);});
            r.addView(del);
            body.addView(r);
            issueRefs.add(is);issuePrices.add(price);
        }
        // manual add
        final Spinner[] addSpinner=new Spinner[1];final EditText[] addPrice=new EditText[1];
        final EditText[] addName=new EditText[1];
        LinearLayout addRow=row();addRow.setPadding(dp(8),dp(10),dp(8),dp(4));addRow.setVisibility(View.GONE);
        if(store.products().length()>0){
            addSpinner[0]=new Spinner(this);
            addSpinner[0].setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,productNames));
            addRow.addView(addSpinner[0],new LinearLayout.LayoutParams(0,-2,1));
        }else{
            addName[0]=input("产品名");addName[0].setTextSize(15);
            addRow.addView(addName[0],new LinearLayout.LayoutParams(0,-2,1));
        }
        addRow.addView(tv("¥",15,DARK));
        addPrice[0]=priceInput("",false);addRow.addView(addPrice[0]);
        body.addView(addRow);
        TextView addBtn=tv("＋ 添加产品",14,GREEN);addBtn.setPadding(dp(8),dp(12),0,dp(4));
        addBtn.setOnClickListener(v->{addRow.setVisibility(View.VISIBLE);addBtn.setVisibility(View.GONE);});
        body.addView(addBtn);
        ScrollView sv=new ScrollView(this);sv.addView(body);
        sv.setLayoutParams(new LinearLayout.LayoutParams(-1,Math.min(dp(420),
            (int)(getResources().getDisplayMetrics().heightPixels*0.55f))));
        sheet.addView(sv);
        TextView totalTv=tvb("总数 ¥"+store.billTotal(bill),15,DARK);
        Runnable updTotal=()->{int t=0;for(int i=0;i<priceInputs.size();i++){
            String v=priceInputs.get(i).getText().toString().trim();
            int mult=store.editMultiplier(itemRefs.get(i),editRegion[0]);
            try{t+=(v.isEmpty()?0:Math.abs(Integer.parseInt(v)))*mult;}catch(Exception ignored){}}
            totalTv.setText("总数 ¥"+t);};
        updRef[0]=updTotal;
        for(EditText e:priceInputs)e.addTextChangedListener(new TextWatcher(){
            public void afterTextChanged(Editable s2){updTotal.run();}
            public void beforeTextChanged(CharSequence s2,int a,int b,int c){}
            public void onTextChanged(CharSequence s2,int a,int b,int c){}});
        totalTv.setGravity(Gravity.END);totalTv.setPadding(0,dp(12),dp(8),0);sheet.addView(totalTv);
        LinearLayout foot=row();foot.setPadding(0,dp(14),0,0);
        TextView cancel=grayBtn("取消",DARK);
        cancel.setOnClickListener(v->holder[0].dismiss());
        foot.addView(cancel,new LinearLayout.LayoutParams(0,-2,1));
        View sp=new View(this);sp.setLayoutParams(new LinearLayout.LayoutParams(dp(12),1));foot.addView(sp);
        TextView save=greenBtn("保存");
        save.setOnClickListener(v->{
            try{
                for(int i=0;i<itemRefs.size();i++){
                    String s=priceInputs.get(i).getText().toString().trim();
                    int amt=Math.abs(s.isEmpty()?0:Integer.parseInt(s));
                    JSONObject ref=itemRefs.get(i);
                    if(ref.has("unitPrice")){
                        ref.put("unitPrice",amt);
                        ref.put("amount",amt*ref.optInt("count",1));
                        JSONArray snap=ref.optJSONArray("includes");
                        if(snap!=null)for(int j=0;j<snap.length();j++){
                            JSONObject o=snap.optJSONObject(j);if(o!=null)o.put("amount",amt);}
                    }else ref.put("amount",amt);
                    if(!s.isEmpty())itemRefs.get(i).put("problem","");
                }
                JSONArray newIssues=new JSONArray();
                JSONArray curIssues=bill.optJSONArray("issues");
                if(curIssues!=null)for(int i=0;i<curIssues.length();i++){JSONObject is=curIssues.optJSONObject(i);
                    if(is!=null&&is.optBoolean("retry"))newIssues.put(is);}
                for(int i=0;i<issueRefs.size();i++){
                    String chosen="";
                    if(issueSpinners.get(i)!=null){
                        int pos=issueSpinners.get(i).getSelectedItemPosition();
                        if(pos>0)chosen=productNames.get(pos);
                    }else if(issueNames.get(i)!=null){
                        chosen=issueNames.get(i).getText().toString().trim();
                    }
                    String ps=issuePrices.get(i).getText().toString().trim();
                    if(!chosen.isEmpty()&&!ps.isEmpty()){
                        bill.optJSONArray("items").put(
                            makeBillItem(chosen,Math.abs(Integer.parseInt(ps)),""));
                    }else newIssues.put(issueRefs.get(i));
                }
                if(addRow.getVisibility()==View.VISIBLE){
                    String chosen=addSpinner[0]!=null
                        ?(addSpinner[0].getSelectedItemPosition()>0?productNames.get(addSpinner[0].getSelectedItemPosition()):"")
                        :(addName[0]==null?"":addName[0].getText().toString().trim());
                    String ps=addPrice[0].getText().toString().trim();
                    if(!chosen.isEmpty()&&!ps.isEmpty()){
                        bill.optJSONArray("items").put(
                            makeBillItem(chosen,Math.abs(Integer.parseInt(ps)),""));
                    }
                }
                bill.put("issues",newIssues);
                if(!editRegion[0].isEmpty())bill.put("region",editRegion[0]);
            }catch(Exception e){toast("价格只能填整数");return;}
            store.save();holder[0].dismiss();toast("已保存");
            if(chatContactId!=null)showChat(chatContactId);
        });
        foot.addView(save,new LinearLayout.LayoutParams(0,-2,1));
        sheet.addView(foot);
        holder[0]=bottomSheet(sheet);
    }

    // ---------- image preview (confirm before send / use) ----------
    Dialog fullscreenDialog(View content){
        Dialog d=new Dialog(this,android.R.style.Theme_Black_NoTitleBar_Fullscreen);
        d.setContentView(content);
        Window w=d.getWindow();
        if(w!=null){w.setLayout(-1,-1);w.setBackgroundDrawable(new ColorDrawable(Color.BLACK));}
        return d;
    }
    void showImagePreview(String contactId,String path){
        Bitmap bm=decodeThumb(path,1600);
        if(bm==null){toast("图片读取失败");new File(path).delete();showChat(contactId);return;}
        FrameLayout root=new FrameLayout(this);root.setBackgroundColor(Color.BLACK);
        ImageView iv=new ImageView(this);iv.setImageBitmap(bm);
        iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
        root.addView(iv,new FrameLayout.LayoutParams(-1,-1));
        // top bar: back / cancel
        LinearLayout top=row();top.setPadding(dp(6),dp(10),dp(6),dp(6));
        FrameLayout back=new FrameLayout(this);
        back.setLayoutParams(new LinearLayout.LayoutParams(dp(48),dp(48)));
        back.setBackground(pressBg(0x33000000,0x55000000,24));
        back.addView(new IconView(6,Color.WHITE,2f),
            new FrameLayout.LayoutParams(dp(24),dp(24),Gravity.CENTER));
        top.addView(back);
        root.addView(top,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        // bottom bar: optional caption + send
        LinearLayout bottom=row();bottom.setPadding(dp(12),dp(10),dp(12),dp(14));
        bottom.setBackgroundColor(0xB3000000);
        EditText caption=new EditText(this);
        caption.setHint("添加配文（可不填）");caption.setTextSize(15);
        caption.setTextColor(Color.WHITE);caption.setHintTextColor(0xFFAAAAAA);
        caption.setBackground(round(0xFF2A2A2A,6));
        caption.setPadding(dp(12),dp(10),dp(12),dp(10));caption.setMinHeight(dp(44));
        caption.setMaxLines(3);
        if(!chatDraft.trim().isEmpty()){caption.setText(chatDraft.trim());
            caption.setSelection(caption.getText().length());}
        bottom.addView(caption,new LinearLayout.LayoutParams(0,-2,1));
        TextView send=tvb("发送",15,Color.WHITE);send.setGravity(Gravity.CENTER);
        send.setBackground(pressBg(GREEN,0xFF06AD56,6));
        send.setPadding(dp(20),0,dp(20),0);
        LinearLayout.LayoutParams slp=new LinearLayout.LayoutParams(-2,dp(44));slp.leftMargin=dp(10);
        bottom.addView(send,slp);
        root.addView(bottom,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        root.setOnApplyWindowInsetsListener((v,insets)->{
            int b=insets.getSystemWindowInsetBottom(),t=insets.getSystemWindowInsetTop();
            bottom.setPadding(dp(12),dp(10),dp(12),dp(14)+b);
            top.setPadding(dp(6),dp(10)+t,dp(6),dp(6));
            return insets;});
        Dialog d=fullscreenDialog(root);
        boolean[] sent={false};
        Runnable cancel=()->{if(sent[0])return;new File(path).delete();chatPanel="";showChat(contactId);};
        back.setOnClickListener(v->d.cancel());
        d.setOnCancelListener(x->cancel.run());
        send.setOnClickListener(v->{
            sent[0]=true;
            String text=caption.getText().toString().trim();
            chatDraft="";chatPanel="";voiceMode=false;
            d.dismiss();
            sendMessage(contactId,text,path);
        });
        d.show();
    }
    void showAvatarPreview(String b64){
        Bitmap bm=decodeB64(b64);
        if(bm==null){toast("图片读取失败");return;}
        FrameLayout root=new FrameLayout(this);root.setBackgroundColor(Color.BLACK);
        LinearLayout center=col();center.setGravity(Gravity.CENTER);
        TextView title=tv("头像预览",16,Color.WHITE);title.setGravity(Gravity.CENTER);
        center.addView(title);
        int side=Math.min(screenW()-dp(96),dp(300));
        ImageView iv=new ImageView(this);iv.setImageBitmap(bm);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        LinearLayout.LayoutParams ilp=new LinearLayout.LayoutParams(side,side);
        ilp.topMargin=dp(20);ilp.gravity=Gravity.CENTER_HORIZONTAL;
        iv.setLayoutParams(ilp);roundClip(iv,6);center.addView(iv);
        TextView hint=tv("将按方形裁切用作头像",12,0xFFAAAAAA);hint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hlp=new LinearLayout.LayoutParams(-1,-2);hlp.topMargin=dp(14);
        center.addView(hint,hlp);
        root.addView(center,new FrameLayout.LayoutParams(-1,-1));
        LinearLayout bottom=row();bottom.setPadding(dp(20),dp(12),dp(20),dp(18));
        TextView cancelBtn=tv("取消",16,Color.WHITE);cancelBtn.setGravity(Gravity.CENTER);
        cancelBtn.setBackground(pressBg(0xFF2A2A2A,0xFF3A3A3A,8));
        cancelBtn.setPadding(dp(16),dp(13),dp(16),dp(13));
        bottom.addView(cancelBtn,new LinearLayout.LayoutParams(0,-2,1));
        View sp=new View(this);sp.setLayoutParams(new LinearLayout.LayoutParams(dp(14),1));bottom.addView(sp);
        TextView use=tvb("使用",16,Color.WHITE);use.setGravity(Gravity.CENTER);
        use.setBackground(pressBg(GREEN,0xFF06AD56,8));
        use.setPadding(dp(16),dp(13),dp(16),dp(13));
        bottom.addView(use,new LinearLayout.LayoutParams(0,-2,1));
        root.addView(bottom,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        root.setOnApplyWindowInsetsListener((v,insets)->{
            bottom.setPadding(dp(20),dp(12),dp(20),dp(18)+insets.getSystemWindowInsetBottom());
            return insets;});
        Dialog d=fullscreenDialog(root);
        cancelBtn.setOnClickListener(v->d.cancel());
        use.setOnClickListener(v->{tempAvatar=b64;refreshAvatarSheet();d.dismiss();});
        d.show();
    }
    // ---------- activity results ----------
    String copyUriToFile(Uri uri){
        try{
            InputStream in=getContentResolver().openInputStream(uri);
            File f=new File(getFilesDir(),"img_"+System.currentTimeMillis()+".jpg");
            FileOutputStream out=new FileOutputStream(f);byte[] buf=new byte[8192];int n;
            while((n=in.read(buf))>0)out.write(buf,0,n);in.close();out.close();
            return f.getAbsolutePath();
        }catch(Exception e){return null;}
    }
    String queryFileName(Uri uri){
        try{android.database.Cursor cur=getContentResolver().query(uri,null,null,null,null);
            if(cur!=null){int idx=cur.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                if(idx>=0&&cur.moveToFirst()){String s=cur.getString(idx);cur.close();return s;}
                cur.close();}
        }catch(Exception ignored){}
        return "文件";
    }
    protected void onActivityResult(int req,int res,Intent data){
        super.onActivityResult(req,res,data);
        if(res!=RESULT_OK)return;
        try{
            if(req==1004&&data!=null&&data.getData()!=null){ // avatar album -> preview first
                Bitmap bm=decodeUri(data.getData(),1024);
                String b64=bm==null?"":compressAvatar(bm);
                if(!b64.isEmpty())showAvatarPreview(b64);
                else toast("图片读取失败");
            }else if(req==1005){ // avatar camera -> preview first
                Bitmap bm=cameraPath==null?null:decodeThumb(cameraPath,1024);
                String b64=bm==null?"":compressAvatar(bm);
                if(!b64.isEmpty())showAvatarPreview(b64);
                else toast("拍照失败");
            }else if(req==1001&&data!=null&&data.getData()!=null&&chatContactId!=null){ // chat album
                String path=copyUriToFile(data.getData());
                if(path!=null)showImagePreview(chatContactId,path);
                else toast("图片读取失败");
            }else if(req==1002&&chatContactId!=null){ // chat camera
                if(cameraPath!=null&&new File(cameraPath).length()>0){
                    File dst=new File(getFilesDir(),"img_"+System.currentTimeMillis()+".jpg");
                    InputStream in=new FileInputStream(cameraPath);
                    FileOutputStream out=new FileOutputStream(dst);byte[] buf=new byte[8192];int n;
                    while((n=in.read(buf))>0)out.write(buf,0,n);in.close();out.close();
                    showImagePreview(chatContactId,dst.getAbsolutePath());
                }else toast("拍照失败");
            }else if(req==1006&&data!=null&&data.getData()!=null){ // AI chat album
                String path=copyUriToFile(data.getData());
                if(path!=null){aiPendingImage=path;if(aiFrom!=null)showAiChat(aiFrom);}
                else toast("图片读取失败");
            }else if(req==1007){ // AI chat camera
                if(cameraPath!=null&&new File(cameraPath).length()>0){
                    File dst=new File(getFilesDir(),"img_"+System.currentTimeMillis()+".jpg");
                    InputStream in=new FileInputStream(cameraPath);
                    FileOutputStream out=new FileOutputStream(dst);byte[] buf=new byte[8192];int n;
                    while((n=in.read(buf))>0)out.write(buf,0,n);in.close();out.close();
                    aiPendingImage=dst.getAbsolutePath();
                    if(aiFrom!=null)showAiChat(aiFrom);
                }else toast("拍照失败");
            }else if(req==1003&&data!=null&&data.getData()!=null&&chatContactId!=null){ // file
                Uri uri=data.getData();
                String mime=getContentResolver().getType(uri);
                String name=queryFileName(uri);
                if(mime!=null&&mime.startsWith("image/")){
                    String path=copyUriToFile(uri);
                    if(path!=null)showImagePreview(chatContactId,path);
                    else toast("图片读取失败");
                }else if(mime!=null&&(mime.startsWith("text/")||mime.equals("application/json"))){
                    InputStream in=getContentResolver().openInputStream(uri);
                    ByteArrayOutputStream o=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;
                    while((n=in.read(buf))>0&&o.size()<200000)o.write(buf,0,n);in.close();
                    String text=o.toString("UTF-8").trim();
                    if(text.isEmpty())sendUnsupportedFile(chatContactId,name);
                    else sendMessage(chatContactId,text,null);
                }else sendUnsupportedFile(chatContactId,name);
            }
        }catch(Exception e){toast("读取失败");}
    }
    // ---------- ledger ----------
    LinearLayout dateCard(Runnable refresh){
        LinearLayout card=row();card.setBackground(round(Color.WHITE,12));card.setElevation(dp(1));
        card.setPadding(dp(12),dp(12),dp(12),dp(12));
        FrameLayout prev=new FrameLayout(this);prev.setBackground(round(0xFFF0F0F0,18));
        prev.setLayoutParams(new LinearLayout.LayoutParams(dp(36),dp(36)));
        prev.addView(new IconView(6,0xFF555555,1.8f),new FrameLayout.LayoutParams(dp(18),dp(18),Gravity.CENTER));
        prev.setOnClickListener(v->{shiftDate(-1);refresh.run();});
        card.addView(prev);
        LinearLayout mid=col();mid.setGravity(Gravity.CENTER);
        TextView d=tvb(store.date(),15,DARK);d.setGravity(Gravity.CENTER);mid.addView(d);
        TextView s=tv(dateLabel(store.date())+(store.date().equals(Store.today())?" · 今天":""),11,GRAY);
        s.setGravity(Gravity.CENTER);mid.addView(s);
        mid.setOnClickListener(v->pickDate(refresh));
        card.addView(mid,new LinearLayout.LayoutParams(0,-2,1));
        if(!store.date().equals(Store.today())){
            TextView today=tv("回到今天",12,GREEN);today.setBackground(round(0xFFE7F8EF,12));
            today.setPadding(dp(10),dp(5),dp(10),dp(5));
            today.setOnClickListener(v->{try{store.settings().put("date",Store.today());}catch(Exception ignored){}
                store.save();refresh.run();});
            LinearLayout.LayoutParams tlp=new LinearLayout.LayoutParams(-2,-2);tlp.rightMargin=dp(8);
            card.addView(today,tlp);
        }
        FrameLayout next=new FrameLayout(this);next.setBackground(round(0xFFF0F0F0,18));
        next.setLayoutParams(new LinearLayout.LayoutParams(dp(36),dp(36)));
        IconView ni=new IconView(6,0xFF555555,1.8f);ni.setRotation(180);
        next.addView(ni,new FrameLayout.LayoutParams(dp(18),dp(18),Gravity.CENTER));
        next.setOnClickListener(v->{shiftDate(1);refresh.run();});
        card.addView(next);
        return card;
    }
    void showLedger(){
        tab="ledger";chatContactId=null;chatPanel="";
        LinearLayout root=col();root.setBackgroundColor(PAGEBG);
        root.addView(titleBar("总账单",null,PAGEBG,true,
            ()->{ledgerSearchOpen=!ledgerSearchOpen;showLedger();},null,
            ()->showAiChat("ledger")));
        LinearLayout body=col();body.setPadding(dp(12),dp(4),dp(12),dp(16));
        // 地区过滤：全部 / 香港 / 澳门
        LinearLayout filterRow=row();filterRow.setPadding(dp(2),dp(8),dp(2),dp(2));
        for(String[] fo:new String[][]{{"all","全部"},{"hk","香港"},{"mo","澳门"}}){
            boolean sel=ledgerRegion.equals(fo[0]);
            int selColor=fo[0].equals("hk")?BLUEGRAY:fo[0].equals("mo")?ORANGE:GREEN;
            TextView pill=tvb(fo[1],14,sel?Color.WHITE:DARK);pill.setGravity(Gravity.CENTER);
            pill.setBackground(pressBg(sel?selColor:Color.WHITE,sel?selColor:PAGEBG,16));
            pill.setPadding(dp(22),dp(8),dp(22),dp(8));pill.setElevation(dp(1));
            LinearLayout.LayoutParams flp=new LinearLayout.LayoutParams(-2,-2);flp.rightMargin=dp(10);
            pill.setOnClickListener(v->{ledgerRegion=fo[0];showLedger();});
            filterRow.addView(pill,flp);
        }
        body.addView(filterRow);
        int probs=dayProblems(store.date());
        if(probs>0){TextView p=tv("有 "+probs+" 处待核对，点联系人进聊天修改",12,RED);
            p.setGravity(Gravity.CENTER);p.setPadding(0,dp(10),0,0);body.addView(p);}
        if(ledgerSearchOpen){
            LinearLayout sw=row();sw.setPadding(0,dp(10),0,0);
            EditText search=input("搜索客户或供应商");search.setBackground(round(Color.WHITE,8));
            search.setTextSize(15);search.setMinHeight(dp(38));
            search.setText(ledgerQuery);search.setSelection(ledgerQuery.length());
            sw.addView(search,new LinearLayout.LayoutParams(0,-2,1));
            TextView cancel=tv("取消",15,GREEN);cancel.setPadding(dp(12),dp(6),dp(2),dp(6));
            cancel.setOnClickListener(v->{ledgerSearchOpen=false;ledgerQuery="";showLedger();});
            sw.addView(cancel);body.addView(sw);
            search.addTextChangedListener(new TextWatcher(){
                public void afterTextChanged(Editable s){ledgerQuery=s.toString();refreshLedgerSections();}
                public void beforeTextChanged(CharSequence s,int a,int b,int c){}
                public void onTextChanged(CharSequence s,int a,int b,int c){}});
        }
        LinearLayout sections=col();sections.setTag("ledgerSections");
        body.addView(sections);
        root.addView(scroll(body));
        LinearLayout foot=row();foot.setBackgroundColor(Color.WHITE);
        foot.setPadding(dp(16),dp(12),dp(16),dp(12));foot.setElevation(dp(4));
        foot.setTag("ledgerFoot");
        root.addView(foot);root.addView(bottomNav());
        show(root);
        fillLedger(sections,foot);
    }
    void refreshLedgerSections(){
        View s=getWindow().getDecorView().findViewWithTag("ledgerSections");
        View f=getWindow().getDecorView().findViewWithTag("ledgerFoot");
        if(s instanceof LinearLayout&&f instanceof LinearLayout)fillLedger((LinearLayout)s,(LinearLayout)f);
    }
    void fillLedger(LinearLayout sections,LinearLayout foot){
        sections.removeAllViews();
        int custTotal=ledgerSection(sections,"customer","客户");
        int suppTotal=ledgerSection(sections,"supplier","供应商");
        foot.removeAllViews();
        int diff=custTotal-suppTotal;
        foot.addView(tv("差值",15,DARK),new LinearLayout.LayoutParams(0,-2,1));
        if(diff!=0)foot.addView(tv(diff>0?"客户多 ":"供应商多 ",12,GRAY));
        foot.addView(tvb("¥"+Math.abs(diff),18,DARK));
    }
    int ledgerSection(LinearLayout body,String type,String label){
        TextView h=tvb(label,16,DARK);
        LinearLayout.LayoutParams hlp=new LinearLayout.LayoutParams(-1,-2);
        hlp.topMargin=dp(18);hlp.bottomMargin=dp(8);hlp.leftMargin=dp(4);
        body.addView(h,hlp);
        String q=ledgerQuery.trim();
        int total=0;boolean any=false;
        for(int i=0;i<store.contacts().length();i++){JSONObject c=store.contacts().optJSONObject(i);
            if(c==null||!c.optString("type").equals(type))continue;
            if(!q.isEmpty()&&!displayName(c).contains(q)&&!c.optString("name").contains(q))continue;
            String cid=c.optString("id");
            List<JSONObject> dayBills=new ArrayList<>();
            for(int j=0;j<store.bills().length();j++){JSONObject b=store.bills().optJSONObject(j);
                if(b!=null&&b.optString("contactId").equals(cid)&&b.optString("date").equals(store.date())
                    &&!b.optBoolean("void")
                    &&(ledgerRegion.equals("all")||ledgerRegion.equals(b.optString("region"))))dayBills.add(b);}
            if(dayBills.isEmpty())continue;
            any=true;int sub=0;for(JSONObject b:dayBills)sub+=store.billTotal(b);total+=sub;
            LinearLayout card=col();card.setBackground(round(Color.WHITE,12));card.setElevation(dp(1));
            LinearLayout.LayoutParams clp=new LinearLayout.LayoutParams(-1,-2);clp.bottomMargin=dp(10);
            LinearLayout r=row();r.setPadding(dp(14),dp(12),dp(14),dp(12));
            r.setBackground(pressBg(0x00000000,PAGEBG,12));
            r.addView(avatarView(c,38));
            TextView nm=tvb(displayName(c),15,DARK);nm.setPadding(dp(10),0,0,0);
            nm.setSingleLine(true);nm.setEllipsize(TextUtils.TruncateAt.END);
            r.addView(nm,new LinearLayout.LayoutParams(0,-2,1));
            int probs=contactProblems(cid,store.date());
            if(probs>0){TextView pt=tv(probs+"处待核对 ",12,RED);r.addView(pt);}
            r.addView(tvb("¥"+sub,15,DARK));
            r.addView(tv(expandedContacts.contains(cid)?"  ▾":"  ▸",13,WEAK));
            r.setOnClickListener(v->{if(expandedContacts.contains(cid))expandedContacts.remove(cid);
                else expandedContacts.add(cid);refreshLedgerSections();});
            card.addView(r);
            if(expandedContacts.contains(cid)){
                card.addView(hline(LINE2,14));
                LinearLayout detail=col();detail.setPadding(dp(14),dp(6),dp(14),dp(10));
                detail.setAlpha(0f);detail.animate().alpha(1f).setDuration(160).start();
                for(JSONObject b:dayBills){
                    JSONArray items=b.optJSONArray("items");
                    if(items!=null)for(int k=0;k<items.length();k++){JSONObject it=items.optJSONObject(k);if(it==null)continue;
                        boolean problem=!it.optString("problem").isEmpty();
                        JSONArray snap=it.optJSONArray("includes");
                        // 涉及独特产品才可展开套餐明细，不涉及的一行带公式
                        String region=b.optString("region");
                        boolean canExpand=store.involvesSpecial(it,region)&&snap!=null&&snap.length()>0;
                        String key=b.optString("id")+":"+k;
                        boolean special=!problem&&store.showSpecialQty(it,region);
                        int rowColr=problem?RED:(special?DARKGREEN:DARK);
                        int rowBg=problem?LIGHTRED:(special?LIGHTGREEN:0);
                        LinearLayout ir=billTableRow(
                            (ledgerRegion.equals("all")?"["+regionName(region)+"] ":"")
                            +it.optString("name")+(canExpand?(expandedPkgs.contains(key)?" ▾":" ▸"):""),
                            itemCalcText(it,region),"¥"+store.effectiveAmount(it,region),
                            rowColr,it.has("unitPrice"),14,false,rowBg);
                        if(canExpand)ir.setOnClickListener(v->{if(expandedPkgs.contains(key))expandedPkgs.remove(key);
                            else expandedPkgs.add(key);refreshLedgerSections();});
                        detail.addView(ir);
                        if(canExpand&&expandedPkgs.contains(key))
                            addPackageSubRows(detail,it,region,problem?RED:GRAY,13,!problem);
                    }
                    JSONArray issues=b.optJSONArray("issues");
                    if(issues!=null)for(int k=0;k<issues.length();k++){JSONObject is=issues.optJSONObject(k);if(is==null)continue;
                        TextView p=tv(is.optString("reason"),12,RED);
                        p.setPadding(dp(6),dp(3),dp(6),dp(3));detail.addView(p);}
                }
                TextView goChat=tv("进聊天 ›",12,GREEN);goChat.setGravity(Gravity.END);
                goChat.setPadding(0,dp(6),dp(6),0);
                goChat.setOnClickListener(v->showChat(cid));
                detail.addView(goChat);
                card.addView(detail);
            }
            body.addView(card,clp);
        }
        if(!any){TextView e=tv("当天暂无账单",13,GRAY);e.setPadding(dp(4),dp(2),0,dp(2));body.addView(e);}
        LinearLayout totalCard=row();totalCard.setBackground(round(Color.WHITE,12));totalCard.setElevation(dp(1));
        totalCard.setPadding(dp(14),dp(13),dp(14),dp(13));
        LinearLayout.LayoutParams tlp=new LinearLayout.LayoutParams(-1,-2);tlp.topMargin=dp(2);
        totalCard.addView(tv(label+"总数",15,DARK),new LinearLayout.LayoutParams(0,-2,1));
        totalCard.addView(tvb("¥"+total,15,DARK));
        body.addView(totalCard,tlp);
        return total;
    }
    // ---------- settings ----------
    LinearLayout settingRow(int icon,String label,String value,int labelColor,Runnable onClick){
        LinearLayout r=row();r.setPadding(dp(16),dp(14),dp(14),dp(14));
        r.setBackground(pressBg(Color.WHITE,PAGEBG,0));
        IconView iv=new IconView(icon,labelColor==RED?RED:0xFF555555,1.7f);
        iv.setLayoutParams(new LinearLayout.LayoutParams(dp(20),dp(20)));
        r.addView(iv);
        TextView lb=tv(label,15,labelColor);lb.setPadding(dp(12),0,0,0);
        r.addView(lb,new LinearLayout.LayoutParams(0,-2,1));
        if(value!=null){TextView v=tv(value,13,WEAK);v.setSingleLine(true);
            v.setEllipsize(TextUtils.TruncateAt.END);v.setMaxWidth(dp(150));r.addView(v);}
        if(onClick!=null){r.addView(tv("  ›",15,WEAK2));r.setOnClickListener(v->onClick.run());}
        return r;
    }
    LinearLayout groupCard(){
        LinearLayout g=col();g.setBackground(round(Color.WHITE,12));g.setElevation(dp(1));
        g.setClipToOutline(true);roundClip(g,12);return g;
    }

    // 独特产品分地区：香港、澳门各选一个，数量共用一个（可负数，默认 1）。
    // 共 3 个设置，改完立即生效，各地区账单按本地区独特产品动态重算。
    LinearLayout specialSettingsCard(){
        LinearLayout card=groupCard();card.setPadding(dp(16),dp(14),dp(16),dp(16));
        card.addView(tvb("独特产品与数量",15,DARK));
        TextView desc=tv("香港、澳门各选一个独特产品，数量共用一个（可负数，默认 1）。"
            +"只有账单地区对应的独特产品按数量乘算，深绿色标记并写公式，如 ¥35*-2=¥-70；"
            +"数量为 1 时不显示数量。改完所有账单立即重算。",13,GRAY2);
        desc.setPadding(0,dp(6),0,dp(12));card.addView(desc);
        List<String> names=new ArrayList<>();List<String> ids=new ArrayList<>();
        names.add("无（不设置）");ids.add("");
        for(int i=0;i<store.products().length();i++){JSONObject pr=store.products().optJSONObject(i);
            if(pr==null)continue;
            names.add(pr.optString("name")+(pr.optString("kind").equals("package")?"（套餐）":""));
            ids.add(pr.optString("id"));}
        TextView preview=tv("",13,DARKGREEN);preview.setPadding(0,dp(12),0,0);
        Runnable updatePreview=()->{
            JSONObject hk=store.product(store.specialProductId("hk"));
            JSONObject mo=store.product(store.specialProductId("mo"));
            if(store.specialQty()==1)
                preview.setText("数量 1：香港「"+(hk==null?"无":hk.optString("name"))+"」、澳门「"
                    +(mo==null?"无":mo.optString("name"))+"」都和普通产品一样，不显示数量。");
            else preview.setText("数量 "+store.specialQty()+"：香港账里「"
                +(hk==null?"无":hk.optString("name"))+"」、澳门账里「"+(mo==null?"无":mo.optString("name"))
                +"」按数量乘算，如 ¥35*"+store.specialQty()+"=¥"+(35*store.specialQty())+"，所有账单已重算。");
        };
        for(String[] cfg:new String[][]{{"香港独特产品","specialProductIdHk","hk"},
                {"澳门独特产品","specialProductIdMo","mo"}}){
            LinearLayout prodRow=row();prodRow.setPadding(0,dp(4),0,dp(4));
            prodRow.addView(tv(cfg[0],15,DARK),new LinearLayout.LayoutParams(dp(104),-2));
            Spinner sp=new Spinner(this);
            sp.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,names));
            int sel=ids.indexOf(store.specialProductId(cfg[2]));sp.setSelection(sel<0?0:sel);
            prodRow.addView(sp,new LinearLayout.LayoutParams(0,-2,1));
            card.addView(prodRow);
            boolean[] init={true};
            sp.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
                public void onItemSelected(AdapterView<?> parent,View v,int pos,long id){
                    if(init[0]){init[0]=false;return;}
                    try{store.settings().put(cfg[1],ids.get(pos));}catch(Exception ignored){}
                    store.save();updatePreview.run();
                }
                public void onNothingSelected(AdapterView<?> parent){}
            });
        }
        LinearLayout qtyRow=row();qtyRow.setPadding(0,dp(12),0,0);
        qtyRow.addView(tv("数量",15,DARK),new LinearLayout.LayoutParams(dp(104),-2));
        TextView minus=tvb("−",18,DARK);minus.setGravity(Gravity.CENTER);
        minus.setBackground(pressBg(0xFFF0F0F0,0xFFE4E4E4,8));
        minus.setLayoutParams(new LinearLayout.LayoutParams(dp(44),dp(44)));
        qtyRow.addView(minus);
        EditText qty=input("1");qty.setText(String.valueOf(store.specialQty()));
        qty.setGravity(Gravity.CENTER);qty.setTextSize(16);
        qty.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_SIGNED);
        LinearLayout.LayoutParams qlp=new LinearLayout.LayoutParams(dp(84),dp(44));
        qlp.leftMargin=dp(8);qlp.rightMargin=dp(8);qty.setLayoutParams(qlp);
        qtyRow.addView(qty);
        TextView plus=tvb("＋",18,DARK);plus.setGravity(Gravity.CENTER);
        plus.setBackground(pressBg(0xFFF0F0F0,0xFFE4E4E4,8));
        plus.setLayoutParams(new LinearLayout.LayoutParams(dp(44),dp(44)));
        qtyRow.addView(plus);
        TextView qtyHint=tv("默认 1，可负数",12,WEAK);qtyHint.setPadding(dp(10),0,0,0);
        qtyRow.addView(qtyHint);
        card.addView(qtyRow);
        card.addView(preview);
        updatePreview.run();
        qty.addTextChangedListener(new TextWatcher(){
            public void afterTextChanged(Editable e){
                String t=e.toString().trim();
                if(t.isEmpty()||t.equals("-"))return;
                try{int q=Integer.parseInt(t);
                    if(q!=store.specialQty()){
                        store.settings().put("specialQty",q);store.save();}
                    updatePreview.run();
                }catch(Exception ignored){}
            }
            public void beforeTextChanged(CharSequence c,int a,int b,int n){}
            public void onTextChanged(CharSequence c,int a,int b,int n){}
        });
        qty.setOnFocusChangeListener((v,has)->{
            if(!has){String t=qty.getText().toString().trim();
                if(t.isEmpty()||t.equals("-"))qty.setText(String.valueOf(store.specialQty()));}});
        minus.setOnClickListener(v->qty.setText(String.valueOf(store.specialQty()-1)));
        plus.setOnClickListener(v->qty.setText(String.valueOf(store.specialQty()+1)));
        return card;
    }
    void showSettings(){
        tab="settings";chatContactId=null;chatPanel="";
        LinearLayout root=col();root.setBackgroundColor(PAGEBG);
        root.addView(titleBar("设置",null,PAGEBG,false,null,null));
        LinearLayout body=col();body.setPadding(dp(12),dp(4),dp(12),dp(16));
        JSONObject st=store.settings();
        String modelDesc=st.optString("model").isEmpty()?"未设置":st.optString("model");
        LinearLayout group1=groupCard();
        group1.addView(settingRow(3,"大模型",modelDesc,DARK,this::showModelSettings));
        group1.addView(hline(LINE2,48));
        group1.addView(settingRow(1,"产品设置",store.products().length()+" 个",DARK,this::showProducts));
        group1.addView(hline(LINE2,48));
        group1.addView(settingRow(15,"AI 聊天","对账 · 分析",DARK,()->showAiChat("settings")));
        body.addView(group1);
        LinearLayout specialCard=specialSettingsCard();
        LinearLayout.LayoutParams sclp=new LinearLayout.LayoutParams(-1,-2);sclp.topMargin=dp(18);
        body.addView(specialCard,sclp);
        TextView dateH=tv("当前记账日期",13,GRAY);
        LinearLayout.LayoutParams dhlp=new LinearLayout.LayoutParams(-1,-2);
        dhlp.topMargin=dp(18);dhlp.bottomMargin=dp(8);dhlp.leftMargin=dp(4);
        body.addView(dateH,dhlp);
        body.addView(dateCard(this::showSettings));
        LinearLayout group2=groupCard();
        LinearLayout.LayoutParams g2lp=new LinearLayout.LayoutParams(-1,-2);g2lp.topMargin=dp(18);
        group2.addView(settingRow(14,"清空全部记录",null,RED,()->
            confirm("清空全部记录","清空所有客户和供应商的聊天和账单记录？所有日期都会删除，联系人和产品保留。不可恢复。",()->{
                try{store.root.put("messages",new JSONArray());store.root.put("bills",new JSONArray());}
                catch(Exception ignored){}
                store.save();toast("已清空");showSettings();})));
        body.addView(group2,g2lp);
        root.addView(scroll(body));root.addView(bottomNav());
        show(root);
    }
    LinearLayout subBar(String title,Runnable onBack,Runnable onPlus){
        LinearLayout bar=row();bar.setBackgroundColor(PAGEBG);
        bar.setPadding(dp(4),dp(4),dp(4),dp(4));
        bar.setLayoutParams(new LinearLayout.LayoutParams(-1,dp(52)));
        bar.addView(iconBtn(6,DARK,22,44,onBack));
        TextView t=tvb(title,17,DARK);t.setGravity(Gravity.CENTER);
        bar.addView(t,new LinearLayout.LayoutParams(0,-1,1));
        if(onPlus!=null)bar.addView(iconBtn(5,DARK,21,44,onPlus));
        else{View sp=new View(this);sp.setLayoutParams(new LinearLayout.LayoutParams(dp(44),1));bar.addView(sp);}
        return bar;
    }
    void showModelSettings(){
        LinearLayout root=col();root.setBackgroundColor(PAGEBG);
        root.addView(subBar("大模型",this::showSettings,null));
        LinearLayout body=col();body.setPadding(dp(12),dp(4),dp(12),dp(16));
        TextView desc=tv("安卓版没有内置模型，识别走你自己配置的 OpenAI 兼容接口。图片识别需要支持视觉的模型。",13,GRAY2);
        desc.setPadding(dp(4),dp(4),dp(4),dp(12));body.addView(desc);
        JSONObject st=store.settings();
        LinearLayout card=groupCard();card.setPadding(dp(16),dp(14),dp(16),dp(16));
        card.addView(tv("接口地址（Base URL）",13,0xFF666666));
        EditText base=input("https://api.deepseek.com/chat/completions");base.setText(st.optString("baseUrl"));
        LinearLayout.LayoutParams blp=new LinearLayout.LayoutParams(-1,-2);blp.topMargin=dp(6);blp.bottomMargin=dp(14);
        card.addView(base,blp);
        card.addView(tv("API Key",13,0xFF666666));
        EditText key=input("sk-...");key.setText(st.optString("apiKey"));
        key.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        LinearLayout.LayoutParams klp=new LinearLayout.LayoutParams(-1,-2);klp.topMargin=dp(6);klp.bottomMargin=dp(14);
        card.addView(key,klp);
        card.addView(tv("模型名称",13,0xFF666666));
        EditText model=input("如 deepseek-flash");model.setText(st.optString("model"));
        LinearLayout.LayoutParams mlp=new LinearLayout.LayoutParams(-1,-2);mlp.topMargin=dp(6);
        card.addView(model,mlp);
        body.addView(card);
        TextView status=tv("",13,GRAY2);status.setPadding(dp(6),dp(12),dp(6),0);
        status.setVisibility(View.GONE);body.addView(status);
        LinearLayout btns=row();btns.setPadding(0,dp(16),0,0);
        TextView test=grayBtn("测试连接",DARK);
        test.setOnClickListener(v->{
            status.setVisibility(View.VISIBLE);
            status.setText("连接中…");status.setTextColor(GRAY2);
            status.setBackground(round(0xFFF0F0F0,8));status.setPadding(dp(12),dp(10),dp(12),dp(10));
            Ai.test(base.getText().toString().trim(),key.getText().toString().trim(),
                model.getText().toString().trim(),new Ai.Cb(){
                public void ok(JSONObject r){runOnUiThread(()->{status.setText("连接成功");
                    status.setTextColor(0xFF067647);status.setBackground(round(0xFFE7F8EF,8));});}
                public void err(String msg){runOnUiThread(()->{status.setText("连接失败："+msg);
                    status.setTextColor(RED);status.setBackground(round(LIGHTRED,8));});}
            });
        });
        btns.addView(test,new LinearLayout.LayoutParams(0,-2,1));
        View sp=new View(this);sp.setLayoutParams(new LinearLayout.LayoutParams(dp(12),1));btns.addView(sp);
        TextView save=greenBtn("保存");
        save.setOnClickListener(v->{
            try{st.put("baseUrl",base.getText().toString().trim());
                st.put("apiKey",key.getText().toString().trim());
                st.put("model",model.getText().toString().trim());}catch(Exception ignored){}
            store.save();toast("已保存");showSettings();
        });
        btns.addView(save,new LinearLayout.LayoutParams(0,-2,1));
        body.addView(btns);
        LinearLayout example=groupCard();example.setPadding(dp(16),dp(14),dp(16),dp(14));
        LinearLayout.LayoutParams elp=new LinearLayout.LayoutParams(-1,-2);elp.topMargin=dp(16);
        example.addView(tvb("试试这样发",14,DARK));
        TextView ex=tv("请客户吃饭花了三百二，还有打车四十五\n苹果 100，运费 35",13,GRAY2);
        ex.setPadding(0,dp(8),0,0);example.addView(ex);
        body.addView(example,elp);
        root.addView(scroll(body));show(root);
    }

    // ---------- AI chat (reconcile / analyze) ----------
    // 把一条账目展开成具体产品行：{产品, 单价, 数量, 金额, 来源套餐}
    // 套餐按内含产品逐个展开，独特产品数量只乘对上的那个。
    List<String[]> expandItemLines(JSONObject it,String region){
        List<String[]> lines=new ArrayList<>();
        JSONArray snap=it.optJSONArray("includes");
        if(snap!=null&&snap.length()>0){
            for(int i=0;i<snap.length();i++){JSONObject o=snap.optJSONObject(i);if(o==null)continue;
                boolean affected=store.specialQty()!=1
                    &&(store.isSpecialItem(it,region)||store.isSpecialIncluded(o,region));
                int qty=affected?store.specialQty():1;
                lines.add(new String[]{o.optString("name"),String.valueOf(o.optInt("amount")),
                    String.valueOf(qty),String.valueOf(o.optInt("amount")*qty),it.optString("name")});
            }
        }else{
            int qty=store.showSpecialQty(it,region)?store.specialQty():1;
            lines.add(new String[]{it.optString("name"),String.valueOf(it.optInt("amount")),
                String.valueOf(qty),String.valueOf(it.optInt("amount")*qty),""});
        }
        return lines;
    }
    // 程序先算好汇总与差异再喂给大模型，避免模型自己算错数；香港、澳门分开算
String ledgerDataText(){
String date=store.date();
Map<String,int[]> agg=new LinkedHashMap<>(); // 地区|产品|单价 -> 客户数量,客户金额,供应商数量,供应商金额
Map<String,int[]> dup=new LinkedHashMap<>(); // 地区|客户/供应商|联系人|产品 -> 条数,总数量,总金额
Map<String,int[]> totals=new LinkedHashMap<>(); // 地区 -> 客户总数,供应商总数
StringBuilder detail=new StringBuilder();
StringBuilder problems=new StringBuilder();
for(String type:new String[]{"customer","supplier"}){
String side=type.equals("customer")?"客户":"供应商";
for(int i=0;i<store.contacts().length();i++){JSONObject c=store.contacts().optJSONObject(i);
if(c==null||!c.optString("type").equals(type))continue;
String cid=c.optString("id");StringBuilder cDetail=new StringBuilder();
for(int j=0;j<store.bills().length();j++){JSONObject b=store.bills().optJSONObject(j);
if(b==null||!b.optString("contactId").equals(cid)||!b.optString("date").equals(date)
||b.optBoolean("void"))continue;
String region=b.optString("region");
int[] tt=totals.get(region);if(tt==null){tt=new int[2];totals.put(region,tt);}
tt[type.equals("customer")?0:1]+=store.billTotal(b);
JSONArray items=b.optJSONArray("items");
if(items!=null)for(int k=0;k<items.length();k++){JSONObject it=items.optJSONObject(k);
if(it==null)continue;
cDetail.append(" - [").append(regionName(region)).append("] ")
.append(it.optString("name"))
.append(" 计算 ").append(itemCalcText(it,region))
.append(" 金额 ¥").append(store.effectiveAmount(it,region)).append("\n");
if(!it.optString("problem").isEmpty())
problems.append(side).append(" ").append(displayName(c)).append("[")
.append(regionName(region)).append("]「").append(it.optString("name"))
.append("」").append(it.optString("problem")).append("\n");
for(String[] ln:expandItemLines(it,region)){
int unit=Integer.parseInt(ln[1]),qty=Integer.parseInt(ln[2]),amt=Integer.parseInt(ln[3]);
String key=region+"\u0001"+ln[0]+"\u0001"+unit;
int[] a=agg.get(key);if(a==null){a=new int[4];agg.put(key,a);}
if(type.equals("customer")){a[0]+=qty;a[1]+=amt;}else{a[2]+=qty;a[3]+=amt;}
String dk=region+"\u0001"+side+"\u0001"+displayName(c)+"\u0001"+ln[0];
int[] d=dup.get(dk);if(d==null){d=new int[3];dup.put(dk,d);}
d[0]++;d[1]+=qty;d[2]+=amt;
}
}
JSONArray issues=b.optJSONArray("issues");
if(issues!=null)for(int k=0;k<issues.length();k++){JSONObject is=issues.optJSONObject(k);
if(is!=null)problems.append(side).append(" ").append(displayName(c)).append("[")
.append(regionName(region)).append("] 未计入：").append(is.optString("reason")).append("\n");}
}
if(cDetail.length()>0)
detail.append(side).append(" ").append(displayName(c)).append("\n").append(cDetail);
}
}
StringBuilder sb=new StringBuilder();
sb.append("记账日期：").append(date).append("（").append(dateLabel(date)).append("）\n");
JSONObject spHk=store.product(store.specialProductId("hk"));
JSONObject spMo=store.product(store.specialProductId("mo"));
sb.append("独特产品设置：香港「").append(spHk==null?"无":spHk.optString("name"))
.append("」、澳门「").append(spMo==null?"无":spMo.optString("name"))
.append("」，共用数量 ").append(store.specialQty())
.append("（只乘账单地区对应的独特产品，含套餐里对上的那个；其余产品数量为1）\n");
int allCust=0,allSupp=0;
for(String region:new String[]{"hk","mo",""}){
int[] tt=totals.get(region);
if(tt==null&&!region.isEmpty())tt=new int[2];
if(tt==null)continue;
allCust+=tt[0];allSupp+=tt[1];
sb.append(regionName(region)).append("：客户总数 ¥").append(tt[0])
.append("，供应商总数 ¥").append(tt[1])
.append("，差值（客户-供应商）¥").append(tt[0]-tt[1]).append("\n");
}
sb.append("全部合计：客户 ¥").append(allCust).append("，供应商 ¥").append(allSupp)
.append("，差值 ¥").append(allCust-allSupp).append("\n");
for(String region:new String[]{"hk","mo",""}){
List<String> keys=new ArrayList<>();
for(String key:agg.keySet())if(key.startsWith(region+"\u0001"))keys.add(key);
if(keys.isEmpty()&&region.isEmpty())continue;
Collections.sort(keys);
sb.append("\n按「产品+单价」汇总（数量差=客户数量-供应商数量，金额差同理）：\n");
if(keys.isEmpty())sb.append("（暂无账单）\n");
for(String key:keys){int[] a=agg.get(key);String[] parts=key.split("\u0001");
sb.append(parts[1]).append(" 单价¥").append(parts[2])
.append(" | 客户 数量").append(a[0]).append(" 金额¥").append(a[1])
.append(" | 供应商 数量").append(a[2]).append(" 金额¥").append(a[3])
.append(" | 数量差").append(a[0]-a[2]).append(" 金额差¥").append(a[1]-a[3]);
if(a[0]!=a[2]||a[1]!=a[3])sb.append(" ←有差异");
sb.append("\n");
}
}
sb.append("\n同一个人同一个产品出现多次/多个（条数>1 或总数量>1）：\n");
boolean anyDup=false;
for(Map.Entry<String,int[]> e:dup.entrySet()){int[] d=e.getValue();
if(d[0]>1||d[1]>1){anyDup=true;String[] parts=e.getKey().split("\u0001");
sb.append("[").append(regionName(parts[0])).append("] ").append(parts[1]).append(" ")
.append(parts[2]).append("「").append(parts[3]).append("」").append(d[0])
.append("条 总数量").append(d[1]).append(" 总金额¥").append(d[2]).append("\n");}}
if(!anyDup)sb.append("（无）\n");
sb.append("\n待核对/未计入：\n").append(problems.length()==0?"（无）\n":problems.toString());
sb.append("\n明细：\n");
String det=detail.length()==0?"（当天暂无账单）\n":detail.toString();
if(det.length()>12000)det=det.substring(0,12000)+"\n（明细过长已截断，汇总数据完整）\n";
sb.append(det);
return sb.toString();
}
 String aiSystemPrompt(){
        return "你是记账对账与分析助手。只能依据下面程序算好的账单数据回答，不要编造，"
            +"不要重新估算总数，引用数字必须与数据一致；数据里没有的就说没有。"
            +"金额为整数元；数量可能为负数（独特产品设置）。套餐已按内含具体产品展开汇总。"
            +"对账标准：分地区对，香港客户对香港供应商、澳门客户对澳门供应商，产品、单价、数量完全对应，"
+"每个地区差值（客户总数-供应商总数）都为0；未标记地区的账单独指出，提醒补标记。"
            +"回答用中文，用Markdown格式：结论用二级标题，重点加粗，差异和明细用Markdown表格，"
            +"提醒用列表，结构清晰但不要啰嗦。用户发图片时结合图片内容和账单数据一起看，"
            +"图片里的数字要和账单数据核对，不一致就指出。\n\n"
            +ledgerDataText();
    }
    void sendAi(String text){
        String t=text.trim();
        String image=aiPendingImage;
        if((t.isEmpty()&&image==null)||aiBusy)return;
        if(t.isEmpty())t="请看这张图片，结合今天的账单数据帮我核对分析。";
        aiMsgs.add(new String[]{"user",t,image==null?"":image});
        aiDraft="";aiPendingImage=null;
        JSONObject st=store.settings();
        String base=st.optString("baseUrl"),key=st.optString("apiKey"),model=st.optString("model");
        if(model.isEmpty()||base.isEmpty()){
            aiMsgs.add(new String[]{"assistant","还没有设置大模型，请到「设置 → 大模型」填写接口地址、模型名和 API Key 后再来。"});
            showAiChat(aiFrom);return;
        }
        JSONArray ms=new JSONArray();
        try{
            JSONObject sys=new JSONObject();sys.put("role","system");sys.put("content",aiSystemPrompt());ms.put(sys);
            int start=Math.max(0,aiMsgs.size()-20);
            int lastImage=-1;
            for(int i=start;i<aiMsgs.size();i++)
                if(aiMsgs.get(i).length>2&&!aiMsgs.get(i)[2].isEmpty())lastImage=i;
            for(int i=start;i<aiMsgs.size();i++){JSONObject m=new JSONObject();
                m.put("role",aiMsgs.get(i)[0]);
                String img=aiMsgs.get(i).length>2?aiMsgs.get(i)[2]:"";
                if(i==lastImage&&!img.isEmpty()){
                    String b64=imageB64(img);
                    if(!b64.isEmpty()){
                        JSONArray parts=new JSONArray();
                        JSONObject tp=new JSONObject();tp.put("type","text");
                        tp.put("text",aiMsgs.get(i)[1]);parts.put(tp);
                        JSONObject ip=new JSONObject();ip.put("type","image_url");
                        JSONObject iu=new JSONObject();
                        iu.put("url","data:image/jpeg;base64,"+b64);
                        ip.put("image_url",iu);parts.put(ip);
                        m.put("content",parts);
                    }else m.put("content",aiMsgs.get(i)[1]);
                }else if(!img.isEmpty())
                    m.put("content","[图片] "+aiMsgs.get(i)[1]);
                else m.put("content",aiMsgs.get(i)[1]);
                ms.put(m);}
        }catch(Exception ignored){}
        String[] placeholder={"assistant",""};
        aiMsgs.add(placeholder);
        aiBusy=true;aiLastRender=0;showAiChat(aiFrom);
        Ai.chatStream(base,key,model,ms,new Ai.StreamCb(){
            public void onDelta(String accumulated){
                placeholder[1]=accumulated;
                long now=System.currentTimeMillis();
                if(now-aiLastRender<90)return;
                aiLastRender=now;
                runOnUiThread(()->{
                    if(aiStreamBubble!=null&&aiFrom!=null){
                        renderMarkdownInto(aiStreamBubble,accumulated+" ▍");
                        if(aiScroll!=null)aiScroll.post(()->aiScroll.fullScroll(View.FOCUS_DOWN));
                    }});
            }
            public void ok(String full){runOnUiThread(()->{aiBusy=false;placeholder[1]=full;
                if(aiFrom!=null)showAiChat(aiFrom);});}
            public void err(String msg){runOnUiThread(()->{aiBusy=false;
                placeholder[1]=(placeholder[1].trim().isEmpty()?"":placeholder[1]+"\n\n")
                    +"**请求失败：**"+msg+"\n\n请检查「设置 → 大模型」的地址、模型和 API Key 后重试。"
                    +(image!=null?"\n\n带图片提问需要模型支持看图（多模态），不支持的模型会报错，可在设置里换支持图片的模型。":"");
                if(aiFrom!=null)showAiChat(aiFrom);});}
        });
    }
    View aiBubble(String role,String text){return aiBubble(role,text,"");}
    View aiBubble(String role,String text,String image){
        boolean mine=role.equals("user");
        LinearLayout wrap=row();wrap.setGravity(mine?Gravity.END:Gravity.START);
        wrap.setPadding(dp(12),dp(5),dp(12),dp(5));
        if(mine){
            LinearLayout content=col();content.setGravity(Gravity.END);
            if(image!=null&&!image.isEmpty()){
                Bitmap bm=decodeThumb(image,540);
                if(bm!=null){ImageView iv=new ImageView(this);iv.setImageBitmap(bm);
                    int w=Math.min((int)(screenW()*0.62f),dp(220));
                    int h=(int)(w*(float)bm.getHeight()/Math.max(1,bm.getWidth()));
                    iv.setLayoutParams(new LinearLayout.LayoutParams(w,Math.min(h,dp(300))));
                    iv.setScaleType(ImageView.ScaleType.CENTER_CROP);roundClip(iv,8);
                    content.addView(iv);}
            }
            TextView t=tv(text,15,DARK);t.setTextIsSelectable(true);
            t.setBackground(round(BUBBLE,8));
            t.setPadding(dp(12),dp(10),dp(12),dp(10));t.setElevation(dp(1));
            t.setMaxWidth((int)(screenW()*0.82f));
            LinearLayout.LayoutParams tlp=new LinearLayout.LayoutParams(-2,-2);
            if(image!=null&&!image.isEmpty())tlp.topMargin=dp(6);
            content.addView(t,tlp);
            wrap.addView(content);
        }else{
            LinearLayout bubble=col();
            bubble.setBackground(round(Color.WHITE,8));
            bubble.setPadding(dp(12),dp(10),dp(12),dp(10));bubble.setElevation(dp(1));
            bubble.setLayoutParams(new LinearLayout.LayoutParams(
                (int)(screenW()*0.88f),-2));
            renderMarkdownInto(bubble,text);
            wrap.addView(bubble);
        }
        return wrap;
    }
    // ---------- Markdown 渲染（标题/加粗/斜体/代码/列表/引用/表格/链接） ----------
    TextView mdText(CharSequence text,float size,int color,boolean bold){
        TextView t=bold?tvb("",size,color):tv("",size,color);
        t.setText(text);t.setTextIsSelectable(true);
        t.setLineSpacing(0,1.18f);
        return t;
    }
    void mdAddBlock(LinearLayout box,View v){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
        if(box.getChildCount()>0)lp.topMargin=dp(7);
        box.addView(v,lp);
    }
    void appendStyled(SpannableStringBuilder sb,String text,Object... spans){
        int start=sb.length();sb.append(text);
        for(Object span:spans)
            sb.setSpan(span,start,sb.length(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }
    CharSequence inlineMd(String s){
        SpannableStringBuilder sb=new SpannableStringBuilder();
        int i=0;
        while(i<s.length()){
            if(s.startsWith("**",i)||s.startsWith("__",i)){
                String mark=s.substring(i,i+2);int end=s.indexOf(mark,i+2);
                if(end>i+2){appendStyled(sb,s.substring(i+2,end),
                    new StyleSpan(Typeface.BOLD));i=end+2;continue;}
            }
            if(s.startsWith("~~",i)){
                int end=s.indexOf("~~",i+2);
                if(end>i+2){appendStyled(sb,s.substring(i+2,end),
                    new StrikethroughSpan());i=end+2;continue;}
            }
            char ch=s.charAt(i);
            if(ch=='`'){
                int end=s.indexOf('`',i+1);
                if(end>i+1){appendStyled(sb,s.substring(i+1,end),
                    new TypefaceSpan("monospace"),
                    new BackgroundColorSpan(0xFFF0F0F0),
                    new ForegroundColorSpan(0xFFB03060));i=end+1;continue;}
            }
            if(ch=='*'||ch=='_'){
                int end=s.indexOf(ch,i+1);
                if(end>i+1){appendStyled(sb,s.substring(i+1,end),
                    new StyleSpan(Typeface.ITALIC));i=end+1;continue;}
            }
            if(ch=='['){
                int mid=s.indexOf("](",i+1);
                int end=mid<0?-1:s.indexOf(')',mid+2);
                if(mid>i+1&&end>mid+2){appendStyled(sb,s.substring(i+1,mid),
                    new ForegroundColorSpan(0xFF576B95),new UnderlineSpan());
                    i=end+1;continue;}
            }
            sb.append(ch);i++;
        }
        return sb;
    }
    List<String> splitTableRow(String line){
        String t=line.trim();
        if(t.startsWith("|"))t=t.substring(1);
        if(t.endsWith("|"))t=t.substring(0,t.length()-1);
        List<String> cells=new ArrayList<>();
        for(String c:t.split("\\|",-1))cells.add(c.trim());
        return cells;
    }
    boolean isTableSep(String line){
        String t=line.trim();
        return t.contains("-")&&t.matches("[|:\\-\\s]+");
    }
    boolean isMdBlockStart(String line){
        String t=line.trim();
        return t.startsWith("#")||t.startsWith("```")||t.startsWith(">")
            ||t.matches("([-*+]|\\d+[.)])\\s+.*")
            ||t.matches("(-{3,}|\\*{3,}|_{3,})");
    }
    void renderMarkdownInto(LinearLayout box,String md){
        box.removeAllViews();
        if(md==null||md.trim().isEmpty()){
            box.addView(mdText("思考中…",15,GRAY2,false));return;
        }
        String[] lines=md.split("\n",-1);
        int i=0;
        while(i<lines.length){
            String line=lines[i],t=line.trim();
            if(t.isEmpty()){i++;continue;}
            if(t.startsWith("```")){
                StringBuilder code=new StringBuilder();i++;
                while(i<lines.length&&!lines[i].trim().startsWith("```")){
                    if(code.length()>0)code.append("\n");
                    code.append(lines[i]);i++;
                }
                if(i<lines.length)i++;
                TextView cv=mdText(code.toString(),13,DARK,false);
                cv.setTypeface(Typeface.MONOSPACE);
                cv.setBackground(round(0xFFF5F5F5,6));
                cv.setPadding(dp(10),dp(8),dp(10),dp(8));
                mdAddBlock(box,cv);continue;
            }
            if(t.contains("|")&&i+1<lines.length&&isTableSep(lines[i+1])){
                List<String> header=splitTableRow(line);
                List<List<String>> rows=new ArrayList<>();
                i+=2;
                while(i<lines.length&&lines[i].trim().contains("|")
                        &&!lines[i].trim().isEmpty()){
                    rows.add(splitTableRow(lines[i]));i++;
                }
                LinearLayout table=col();
                table.setBackground(round(0xFFF8FAF8,6));
                table.setPadding(dp(4),dp(4),dp(4),dp(4));
                int cols=header.size();
                float cellSize=cols>5?11:13;
                LinearLayout hr=row();
                for(String cell:header){
                    TextView c=mdText(inlineMd(cell),cellSize,DARKGREEN,true);
                    c.setBackground(round(LIGHTGREEN,4));
                    c.setPadding(dp(6),dp(5),dp(6),dp(5));
                    LinearLayout.LayoutParams clp=new LinearLayout.LayoutParams(0,-2,1);
                    clp.leftMargin=dp(2);clp.rightMargin=dp(2);
                    hr.addView(c,clp);
                }
                table.addView(hr);
                for(List<String> r:rows){
                    table.addView(hline(LINE2,4));
                    LinearLayout tr=row();
                    for(int c=0;c<cols;c++){
                        String cell=c<r.size()?r.get(c):"";
                        TextView cv=mdText(inlineMd(cell),cellSize,DARK,false);
                        cv.setPadding(dp(6),dp(5),dp(6),dp(5));
                        LinearLayout.LayoutParams clp=new LinearLayout.LayoutParams(0,-2,1);
                        clp.leftMargin=dp(2);clp.rightMargin=dp(2);
                        tr.addView(cv,clp);
                    }
                    table.addView(tr);
                }
                mdAddBlock(box,table);continue;
            }
            if(t.matches("#{1,6}\\s+.*")){
                int level=0;while(level<t.length()&&t.charAt(level)=='#')level++;
                float size=level==1?19:level==2?17:level==3?16:15;
                mdAddBlock(box,mdText(inlineMd(t.substring(level).trim()),
                    size,level<=2?DARKGREEN:DARK,true));
                i++;continue;
            }
            if(t.matches("(-{3,}|\\*{3,}|_{3,})")){
                mdAddBlock(box,hline(LINE,0));i++;continue;
            }
            if(t.startsWith(">")){
                LinearLayout qr=row();
                View bar=new View(this);bar.setBackgroundColor(GREEN);
                bar.setLayoutParams(new LinearLayout.LayoutParams(dp(3),-1));
                qr.addView(bar);
                TextView qt=mdText(inlineMd(t.substring(1).trim()),14,GRAY2,false);
                qt.setPadding(dp(10),dp(2),0,dp(2));
                qr.addView(qt,new LinearLayout.LayoutParams(0,-2,1));
                mdAddBlock(box,qr);i++;continue;
            }
            java.util.regex.Matcher lm=java.util.regex.Pattern
                .compile("^(\\s*)([-*+]|\\d+[.)])\\s+(.*)$").matcher(line);
            if(lm.matches()){
                int indent=lm.group(1).length()/2;
                String marker=lm.group(2),content=lm.group(3);
                if(content.startsWith("[ ] "))content="☐ "+content.substring(4);
                else if(content.startsWith("[x] ")||content.startsWith("[X] "))
                    content="☑ "+content.substring(4);
                LinearLayout lr=row();
                TextView bullet=mdText(marker.matches("\\d+[.)]")?marker:"•",15,DARKGREEN,true);
                bullet.setGravity(Gravity.END);
                bullet.setLayoutParams(new LinearLayout.LayoutParams(dp(22+indent*16),-2));
                lr.addView(bullet);
                TextView ct=mdText(inlineMd(content),15,DARK,false);
                ct.setPadding(dp(7),0,0,0);
                lr.addView(ct,new LinearLayout.LayoutParams(0,-2,1));
                mdAddBlock(box,lr);i++;continue;
            }
            StringBuilder para=new StringBuilder(t);i++;
            while(i<lines.length&&!lines[i].trim().isEmpty()
                    &&!isMdBlockStart(lines[i])
                    &&!(lines[i].trim().contains("|")&&i+1<lines.length
                        &&isTableSep(lines[i+1]))){
                para.append("\n").append(lines[i].trim());i++;
            }
            mdAddBlock(box,mdText(inlineMd(para.toString()),15,DARK,false));
        }
    }
    void showAiImageSheet(){
        LinearLayout sheet=col();sheet.setBackground(roundTop(NAVBG,16));
        sheet.setPadding(dp(12),dp(12),dp(12),dp(20));
        Dialog[] holder=new Dialog[1];
        String[][] opts={{"相册","从相册选图片"},{"拍照","拍一张发给 AI"}};
        for(int i=0;i<opts.length;i++){final int idx=i;
            TextView item=tvb(opts[i][0],16,DARK);item.setGravity(Gravity.CENTER);
            item.setBackground(pressBg(Color.WHITE,PAGEBG,12));
            item.setPadding(0,dp(15),0,dp(15));
            LinearLayout.LayoutParams ilp=new LinearLayout.LayoutParams(-1,-2);
            if(i>0)ilp.topMargin=dp(8);
            item.setOnClickListener(v->{holder[0].dismiss();
                if(idx==0){Intent it=new Intent(Intent.ACTION_GET_CONTENT);
                    it.setType("image/*");startActivityForResult(it,1006);}
                else launchCamera(1007);});
            sheet.addView(item,ilp);
        }
        TextView cancel=tv("取消",16,DARK);cancel.setGravity(Gravity.CENTER);
        cancel.setBackground(pressBg(Color.WHITE,PAGEBG,12));cancel.setPadding(0,dp(15),0,dp(15));
        LinearLayout.LayoutParams clp=new LinearLayout.LayoutParams(-1,-2);clp.topMargin=dp(8);
        cancel.setOnClickListener(v->holder[0].dismiss());
        sheet.addView(cancel,clp);
        holder[0]=bottomSheet(sheet);
    }
    void showAiChat(String from){
        aiFrom=from==null?"ledger":from;
        LinearLayout root=col();root.setBackgroundColor(CHATBG);
        root.addView(subBar("AI 聊天",()->{String f=aiFrom;aiFrom=null;
            if(f!=null&&f.equals("settings"))showSettings();else showLedger();},null));
        TextView sub=tv(dateLabel(store.date())+" 的总账 · 可对账、分析，数据每次发送时按最新账单计算",12,GRAY);
        sub.setGravity(Gravity.CENTER);sub.setPadding(dp(12),0,dp(12),dp(8));root.addView(sub);
        LinearLayout chips=row();chips.setPadding(dp(12),0,dp(12),dp(8));
        String[][] acts={
            {"对账","请分地区对一下今天的总账：香港客户对香港供应商、澳门客户对澳门供应商，产品、价格、数量要完全对应，每个地区差值应为0。"
                +"先分别给结论（香港、澳门是否对平、差值多少），不对的话逐项指出哪里有差异：哪个地区、哪个产品、哪边多或少、"
                +"数量差和金额差各多少，并指出可能出在哪笔账、该去核对什么。未标记地区的账也提醒我。"},
            {"分析账单","请分析今天的账单：整体情况、香港和澳门各自情况、客户和供应商分布、产品分布；"
                +"特别提醒同一个客户同一个产品买了多个或多次的情况（客户、产品、条数、总数量、总金额）；"
                +"再指出价格不一致、待核对等异常，最后给简短建议。"}};
        for(String[] a:acts){
            TextView chip=tvb(a[0],14,DARKGREEN);chip.setGravity(Gravity.CENTER);
            chip.setBackground(pressBg(Color.WHITE,LIGHTGREEN,16));
            chip.setPadding(dp(18),dp(8),dp(18),dp(8));chip.setElevation(dp(1));
            LinearLayout.LayoutParams clp=new LinearLayout.LayoutParams(-2,-2);clp.rightMargin=dp(10);
            chip.setOnClickListener(v->sendAi(a[1]));
            chips.addView(chip,clp);
        }
        TextView clear=tv("清空对话",13,GRAY);clear.setPadding(dp(8),dp(8),dp(8),dp(8));
        clear.setOnClickListener(v->{if(!aiBusy){aiMsgs.clear();aiPendingImage=null;showAiChat(aiFrom);}});
        chips.addView(clear);
        root.addView(chips);
        LinearLayout list=col();list.setPadding(0,dp(4),0,dp(10));
        if(aiMsgs.isEmpty())
            list.addView(aiBubble("assistant","我可以帮你对今天的总账，或者分析账单情况。\n\n"
                +"- 点上面 **「对账」**：香港对香港、澳门对澳门，看产品、价格、数量是否完全对应，差值是否为 0\n"
                +"- 点 **「分析账单」**：看地区分布，以及同客户同产品买多个的提醒\n\n"
                +"也可以直接打字问我，回复会**流式输出**。"));
        aiStreamBubble=null;
        for(int idx=0;idx<aiMsgs.size();idx++){
            String[] m=aiMsgs.get(idx);
            View bubble=aiBubble(m[0],m[1],m.length>2?m[2]:"");
            list.addView(bubble);
            if(aiBusy&&idx==aiMsgs.size()-1&&m[0].equals("assistant")){
                LinearLayout wrap=(LinearLayout)bubble;
                aiStreamBubble=(LinearLayout)wrap.getChildAt(0);
            }
        }
        ScrollView sv=scroll(list);aiScroll=sv;root.addView(sv);
        sv.post(()->sv.fullScroll(View.FOCUS_DOWN));
        LinearLayout bar=col();bar.setBackgroundColor(NAVBG);
        bar.addView(hline(0xFFDCDCDC,0));
        if(aiPendingImage!=null){
            LinearLayout preview=row();preview.setPadding(dp(12),dp(8),dp(12),0);
            Bitmap bm=decodeThumb(aiPendingImage,300);
            if(bm!=null){ImageView iv=new ImageView(this);iv.setImageBitmap(bm);
                iv.setLayoutParams(new LinearLayout.LayoutParams(dp(56),dp(56)));
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);roundClip(iv,8);
                preview.addView(iv);}
            TextView tip=tv("已选图片，点发送发给 AI",13,GRAY2);
            tip.setPadding(dp(10),0,0,0);
            preview.addView(tip,new LinearLayout.LayoutParams(0,-2,1));
            TextView remove=tvb("✕",16,RED);remove.setPadding(dp(10),dp(6),dp(4),dp(6));
            remove.setOnClickListener(v->{aiPendingImage=null;showAiChat(aiFrom);});
            preview.addView(remove);
            bar.addView(preview);
        }
        LinearLayout in=row();in.setPadding(dp(8),dp(8),dp(8),dp(8));
        FrameLayout imgBtn=new FrameLayout(this);
        imgBtn.setBackground(roundStroke(Color.TRANSPARENT,20,0xFF888888));
        LinearLayout.LayoutParams ibp=new LinearLayout.LayoutParams(dp(40),dp(40));
        ibp.rightMargin=dp(8);imgBtn.setLayoutParams(ibp);
        imgBtn.addView(new IconView(11,0xFF555555,1.7f),
            new FrameLayout.LayoutParams(dp(24),dp(24),Gravity.CENTER));
        imgBtn.setOnClickListener(v->{if(!aiBusy)showAiImageSheet();});
        in.addView(imgBtn);
        EditText et=new EditText(this);
        et.setHint(aiPendingImage!=null?"可补充说明，或直接发送":"问 AI，如 哪里对不上？");
        et.setTextSize(16);et.setTextColor(DARK);et.setHintTextColor(WEAK);
        et.setBackground(round(Color.WHITE,6));et.setPadding(dp(10),dp(9),dp(10),dp(9));
        et.setMinHeight(dp(40));et.setMaxHeight(dp(112));et.setMaxLines(5);
        et.setText(aiDraft);et.setSelection(aiDraft.length());
        et.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
        et.addTextChangedListener(new TextWatcher(){
            public void afterTextChanged(Editable s){aiDraft=s.toString();}
            public void beforeTextChanged(CharSequence s,int a,int b,int c){}
            public void onTextChanged(CharSequence s,int a,int b,int c){}});
        in.addView(et);
        TextView send=tvb(aiBusy?"…":"发送",15,Color.WHITE);send.setGravity(Gravity.CENTER);
        send.setBackground(pressBg(aiBusy?WEAK:GREEN,0xFF06AD56,6));
        send.setPadding(dp(18),0,dp(18),0);
        LinearLayout.LayoutParams slp=new LinearLayout.LayoutParams(-2,dp(40));slp.leftMargin=dp(8);
        send.setLayoutParams(slp);
        send.setOnClickListener(v->sendAi(et.getText().toString()));
        in.addView(send);
        bar.addView(in);
        bar.setOnApplyWindowInsetsListener((v,insets)->{
            in.setPadding(dp(8),dp(8),dp(8),dp(8)+insets.getSystemWindowInsetBottom());
            return insets;});
        root.addView(bar);
        show(root);
    }
    // ---------- products ----------
    String productQuery="";
    void showProducts(){
        LinearLayout root=col();root.setBackgroundColor(PAGEBG);
        root.addView(subBar("产品设置",this::showSettings,()->editProduct(null)));
        LinearLayout body=col();body.setPadding(dp(12),dp(4),dp(12),dp(16));
        TextView desc=tv("账上只能出现这里设置好的产品，价格从聊天报价里取。套餐报价是套餐内每个产品的价格，总价按包含数量算：如汽车含轮子、方向盘 2 个产品，发「汽车35」记 2*35=70，展开可看每个产品 35。套餐内价格与单独记该产品的价格互不影响。",13,GRAY2);
        desc.setPadding(dp(4),dp(4),dp(4),dp(10));body.addView(desc);
        EditText search=input("搜索产品");search.setBackground(round(Color.WHITE,8));
        search.setTextSize(15);search.setMinHeight(dp(38));
        search.setText(productQuery);search.setSelection(productQuery.length());
        body.addView(search);
        LinearLayout listBox=col();listBox.setTag("productList");body.addView(listBox);
        TextView add=greenBtn("新增产品");
        LinearLayout.LayoutParams alp=new LinearLayout.LayoutParams(-1,-2);alp.topMargin=dp(18);
        add.setOnClickListener(v->editProduct(null));
        body.addView(add,alp);
        search.addTextChangedListener(new TextWatcher(){
            public void afterTextChanged(Editable s){productQuery=s.toString();fillProducts(listBox);}
            public void beforeTextChanged(CharSequence s,int a,int b,int c){}
            public void onTextChanged(CharSequence s,int a,int b,int c){}});
        root.addView(scroll(body));show(root);fillProducts(listBox);
    }
    void fillProducts(LinearLayout body){
        body.removeAllViews();
        String q=productQuery.trim();
        for(String kind:new String[]{"single","package"}){
            TextView h=tv(kind.equals("single")?"单个产品":"套餐",13,GRAY);
            LinearLayout.LayoutParams hlp=new LinearLayout.LayoutParams(-1,-2);
            hlp.topMargin=dp(16);hlp.bottomMargin=dp(8);hlp.leftMargin=dp(4);
            body.addView(h,hlp);
            LinearLayout card=groupCard();
            boolean any=false;boolean first=true;
            for(int i=0;i<store.products().length();i++){JSONObject p=store.products().optJSONObject(i);
                if(p==null||!p.optString("kind").equals(kind))continue;
                if(!q.isEmpty()&&!p.optString("name").contains(q))continue;
                any=true;
                if(!first)card.addView(hline(LINE2,16));first=false;
                LinearLayout r=row();r.setPadding(dp(16),dp(12),dp(10),dp(12));
                LinearLayout mid=col();
                LinearLayout nameRow=row();
                nameRow.addView(tv(p.optString("name"),15,DARK));
                TextView tag=tv(kind.equals("single")?"单个":"套餐",11,
                    kind.equals("single")?0xFF067647:0xFFD97C06);
                tag.setBackground(round(kind.equals("single")?0xFFE7F8EF:0xFFFFF3E0,4));
                tag.setPadding(dp(6),dp(2),dp(6),dp(2));
                LinearLayout.LayoutParams tglp=new LinearLayout.LayoutParams(-2,-2);tglp.leftMargin=dp(8);
                nameRow.addView(tag,tglp);
                mid.addView(nameRow);
                if(kind.equals("package")){
                    List<String> names=new ArrayList<>();JSONArray inc=p.optJSONArray("includes");
                    if(inc!=null)for(int j=0;j<inc.length();j++){JSONObject ip=store.product(inc.optString(j));
                        if(ip!=null)names.add(ip.optString("name"));}
                    TextView incTv=tv("包含："+String.join("、",names)+"（共 "+names.size()+" 个）",12,GRAY);
                    incTv.setPadding(0,dp(4),0,0);mid.addView(incTv);
                }
                r.addView(mid,new LinearLayout.LayoutParams(0,-2,1));
                String pid=p.optString("id");
                TextView edit=tv("编辑",13,GREEN);edit.setPadding(dp(10),dp(8),dp(6),dp(8));
                edit.setOnClickListener(v->editProduct(pid));r.addView(edit);
                TextView del=tv("删除",13,RED);del.setPadding(dp(6),dp(8),dp(6),dp(8));
                del.setOnClickListener(v->confirm("删除产品","删除后套餐包含中也会移除，已记账单不受影响。",()->{
                    deleteProduct(pid);showProducts();}));
                r.addView(del);
                card.addView(r);
            }
            if(!any){TextView e=tv(q.isEmpty()?"暂无":"没有匹配的产品",13,GRAY);
                e.setPadding(dp(16),dp(14),0,dp(14));card.addView(e);}
            body.addView(card);
        }
    }
    void deleteProduct(String id){
        JSONArray arr=new JSONArray();
        for(int i=0;i<store.products().length();i++){JSONObject p=store.products().optJSONObject(i);
            if(p==null||p.optString("id").equals(id))continue;
            JSONArray inc=p.optJSONArray("includes");
            if(inc!=null){JSONArray ni=new JSONArray();
                for(int j=0;j<inc.length();j++)if(!inc.optString(j).equals(id))ni.put(inc.optString(j));
                try{p.put("includes",ni);}catch(Exception ignored){}}
            arr.put(p);
        }
        try{store.root.put("products",arr);
            if(id.equals(store.specialProductId("")))store.settings().put("specialProductId","");
            if(id.equals(store.specialProductId("hk")))store.settings().put("specialProductIdHk","");
            if(id.equals(store.specialProductId("mo")))store.settings().put("specialProductIdMo","");
        }catch(Exception ignored){}
        store.save();
    }
    void editProduct(String id){
        JSONObject exist=id==null?null:store.product(id);
        LinearLayout root=col();root.setBackgroundColor(PAGEBG);
        root.addView(subBar(exist==null?"新增产品":"编辑产品",this::showProducts,null));
        LinearLayout body=col();body.setPadding(dp(12),dp(4),dp(12),dp(16));
        LinearLayout card=groupCard();card.setPadding(dp(16),dp(14),dp(16),dp(16));
        card.addView(tv("产品名称",13,0xFF666666));
        EditText name=input("填写产品名称");
        if(exist!=null)name.setText(exist.optString("name"));
        LinearLayout.LayoutParams nlp=new LinearLayout.LayoutParams(-1,-2);nlp.topMargin=dp(6);nlp.bottomMargin=dp(16);
        card.addView(name,nlp);
        card.addView(tv("类型",13,0xFF666666));
        LinearLayout typeRow=row();typeRow.setPadding(0,dp(8),0,0);
        boolean[] isPkg={exist!=null&&exist.optString("kind").equals("package")};
        TextView singleBtn=tv("单个产品",15,DARK);singleBtn.setGravity(Gravity.CENTER);
        singleBtn.setPadding(0,dp(11),0,dp(11));
        TextView pkgBtn=tv("套餐",15,DARK);pkgBtn.setGravity(Gravity.CENTER);
        pkgBtn.setPadding(0,dp(11),0,dp(11));
        typeRow.addView(singleBtn,new LinearLayout.LayoutParams(0,-2,1));
        View tsp=new View(this);tsp.setLayoutParams(new LinearLayout.LayoutParams(dp(10),1));typeRow.addView(tsp);
        typeRow.addView(pkgBtn,new LinearLayout.LayoutParams(0,-2,1));
        card.addView(typeRow);
        body.addView(card);
        LinearLayout pkgBox=col();
        TextView incH=tv("包含的产品（勾选）",13,GRAY);
        LinearLayout.LayoutParams ihlp=new LinearLayout.LayoutParams(-1,-2);
        ihlp.topMargin=dp(18);ihlp.bottomMargin=dp(8);ihlp.leftMargin=dp(4);
        pkgBox.addView(incH,ihlp);
        EditText incSearch=input("搜索单个产品");incSearch.setBackground(round(Color.WHITE,8));
        incSearch.setTextSize(15);incSearch.setMinHeight(dp(38));
        pkgBox.addView(incSearch);
        LinearLayout incList=col();pkgBox.addView(incList);
        HashSet<String> chosen=new HashSet<>();
        if(exist!=null&&exist.optJSONArray("includes")!=null){
            JSONArray inc=exist.optJSONArray("includes");
            for(int i=0;i<inc.length();i++)chosen.add(inc.optString(i));
        }
        Runnable[] fillInc=new Runnable[1];
        fillInc[0]=()->{
            incList.removeAllViews();
            String q=incSearch.getText().toString().trim();
            LinearLayout incCard=groupCard();
            LinearLayout.LayoutParams iclp=new LinearLayout.LayoutParams(-1,-2);iclp.topMargin=dp(10);
            boolean any=false;boolean first=true;
            for(int i=0;i<store.products().length();i++){JSONObject p=store.products().optJSONObject(i);
                if(p==null||!p.optString("kind").equals("single"))continue;
                if(id!=null&&p.optString("id").equals(id))continue;
                if(!q.isEmpty()&&!p.optString("name").contains(q))continue;
                any=true;if(!first)incCard.addView(hline(LINE2,16));first=false;
                LinearLayout r=row();r.setPadding(dp(16),dp(12),dp(16),dp(12));
                r.setBackground(pressBg(Color.WHITE,PAGEBG,0));
                r.addView(tv(p.optString("name"),15,DARK),new LinearLayout.LayoutParams(0,-2,1));
                FrameLayout check=new FrameLayout(this);
                boolean sel=chosen.contains(p.optString("id"));
                check.setBackground(sel?round(GREEN,11):roundStroke(Color.WHITE,11,WEAK2));
                check.setLayoutParams(new LinearLayout.LayoutParams(dp(22),dp(22)));
                if(sel)check.addView(tv("✓",13,Color.WHITE),
                    new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER));
                r.addView(check);
                String pid=p.optString("id");
                r.setOnClickListener(v->{if(chosen.contains(pid))chosen.remove(pid);else chosen.add(pid);
                    fillInc[0].run();});
                incCard.addView(r);
            }
            if(!any){TextView e=tv("还没有单个产品，请先添加单个产品",13,RED);
                e.setPadding(dp(16),dp(14),0,dp(14));incCard.addView(e);}
            incList.addView(incCard,iclp);
        };
        incSearch.addTextChangedListener(new TextWatcher(){
            public void afterTextChanged(Editable s){fillInc[0].run();}
            public void beforeTextChanged(CharSequence s,int a,int b,int c){}
            public void onTextChanged(CharSequence s,int a,int b,int c){}});
        body.addView(pkgBox);
        Runnable toggle=()->{
            singleBtn.setBackground(roundStroke(isPkg[0]?PAGEBG:0xFFE7F8EF,8,isPkg[0]?LINE:GREEN));
            singleBtn.setTextColor(isPkg[0]?GRAY2:GREEN);
            pkgBtn.setBackground(roundStroke(isPkg[0]?0xFFFFF3E0:PAGEBG,8,isPkg[0]?ORANGE:LINE));
            pkgBtn.setTextColor(isPkg[0]?0xFFD97C06:GRAY2);
            pkgBox.setVisibility(isPkg[0]?View.VISIBLE:View.GONE);
        };
        singleBtn.setOnClickListener(v->{isPkg[0]=false;toggle.run();});
        pkgBtn.setOnClickListener(v->{isPkg[0]=true;toggle.run();fillInc[0].run();});
        toggle.run();fillInc[0].run();
        TextView save=greenBtn("保存");
        LinearLayout.LayoutParams svlp=new LinearLayout.LayoutParams(-1,-2);svlp.topMargin=dp(22);
        save.setOnClickListener(v->{
            String n=name.getText().toString().trim();
            if(n.isEmpty()){toast("名称不能为空");return;}
            if(isPkg[0]&&chosen.isEmpty()){toast("套餐至少勾选 1 个产品");return;}
            try{
                JSONObject p=exist;
                if(p==null){p=new JSONObject();p.put("id",Store.uid());store.products().put(p);}
                String oldName=p.optString("name");
                p.put("name",n);p.put("kind",isPkg[0]?"package":"single");
                if(!oldName.isEmpty()&&!oldName.equals(n)){
                    // 改名同步到已记账单，独特产品/套餐展开才能继续对上
                    for(int i=0;i<store.bills().length();i++){JSONObject b=store.bills().optJSONObject(i);
                        JSONArray its=b==null?null:b.optJSONArray("items");if(its==null)continue;
                        for(int j=0;j<its.length();j++){JSONObject it=its.optJSONObject(j);if(it==null)continue;
                            if(oldName.equals(it.optString("name")))it.put("name",n);
                            JSONArray snap=it.optJSONArray("includes");
                            if(snap!=null)for(int x=0;x<snap.length();x++){JSONObject o=snap.optJSONObject(x);
                                if(o!=null&&oldName.equals(o.optString("name")))o.put("name",n);}}}
                }
                JSONArray inc=new JSONArray();for(String cid:chosen)inc.put(cid);
                p.put("includes",inc);
            }catch(Exception ignored){}
            store.save();showProducts();
        });
        body.addView(save,svlp);
        root.addView(scroll(body));show(root);
    }
}
