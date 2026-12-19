package com.lucian.bookkeeping;
import android.content.Context;
import org.json.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;

public class Store {
    public JSONObject root;
    private File file;
    public Store(Context c){
        file=new File(c.getFilesDir(),"data.json");
        try{
            if(file.exists()){
                String s=read(file); root=new JSONObject(s);
            } else root=new JSONObject();
        }catch(Exception e){ root=new JSONObject(); }
        ensure();
    }
    void ensure(){
        try{
            if(!root.has("contacts"))root.put("contacts",new JSONArray());
            if(!root.has("products"))root.put("products",new JSONArray());
            if(!root.has("messages"))root.put("messages",new JSONArray());
            if(!root.has("bills"))root.put("bills",new JSONArray());
            if(!root.has("settings"))root.put("settings",new JSONObject());
            JSONObject st=root.getJSONObject("settings");
            if(!st.has("date"))st.put("date",today());
            if(!st.has("baseUrl"))st.put("baseUrl","https://api.openai.com/v1");
            if(!st.has("apiKey"))st.put("apiKey","");
            if(!st.has("model"))st.put("model","");
        }catch(Exception ignored){}
    }
    public static String today(){return new SimpleDateFormat("yyyy-MM-dd",Locale.CHINA).format(new Date());}
    public synchronized void save(){
        try{ FileWriter w=new FileWriter(file); w.write(root.toString()); w.close(); }catch(Exception ignored){}
    }
    static String read(File f)throws Exception{
        FileInputStream in=new FileInputStream(f); ByteArrayOutputStream o=new ByteArrayOutputStream();
        byte[] b=new byte[8192];int n;while((n=in.read(b))>0)o.write(b,0,n);in.close();
        return o.toString("UTF-8");
    }
    public JSONArray contacts(){return root.optJSONArray("contacts");}
    public JSONArray products(){return root.optJSONArray("products");}
    public JSONArray messages(){return root.optJSONArray("messages");}
    public JSONArray bills(){return root.optJSONArray("bills");}
    public JSONObject settings(){return root.optJSONObject("settings");}
    public String date(){return settings().optString("date",today());}
    public static String uid(){return Long.toString(System.currentTimeMillis(),36)+Integer.toString(new Random().nextInt(99999),36);}
    public JSONObject contact(String id){for(int i=0;i<contacts().length();i++){JSONObject c=contacts().optJSONObject(i);if(c!=null&&c.optString("id").equals(id))return c;}return null;}
    public JSONObject productByName(String name){for(int i=0;i<products().length();i++){JSONObject p=products().optJSONObject(i);if(p!=null&&p.optString("name").equals(name))return p;}return null;}
    public JSONObject product(String id){for(int i=0;i<products().length();i++){JSONObject p=products().optJSONObject(i);if(p!=null&&p.optString("id").equals(id))return p;}return null;}
    public JSONObject bill(String id){for(int i=0;i<bills().length();i++){JSONObject b=bills().optJSONObject(i);if(b!=null&&b.optString("id").equals(id))return b;}return null;}
    public JSONObject billForMessage(String mid){for(int i=0;i<bills().length();i++){JSONObject b=bills().optJSONObject(i);if(b!=null&&b.optString("messageId").equals(mid))return b;}return null;}
    public static int billTotal(JSONObject bill){
        if(bill==null||bill.optBoolean("void"))return 0;
        int t=0;JSONArray items=bill.optJSONArray("items");
        if(items!=null)for(int i=0;i<items.length();i++)t+=items.optJSONObject(i).optInt("amount",0);
        return t;
    }
    public int contactDayTotal(String contactId,String date){
        int t=0;for(int i=0;i<bills().length();i++){JSONObject b=bills().optJSONObject(i);
            if(b!=null&&b.optString("contactId").equals(contactId)&&b.optString("date").equals(date))t+=billTotal(b);}
        return t;
    }
}
