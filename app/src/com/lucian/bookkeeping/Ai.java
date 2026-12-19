package com.lucian.bookkeeping;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

public class Ai {
    public interface Cb{ void ok(JSONObject r); void err(String msg); }
    static String endpoint(String base){
        String b=base.trim(); while(b.endsWith("/"))b=b.substring(0,b.length()-1);
        if(b.endsWith("/chat/completions"))return b;
        return b+"/chat/completions";
    }
    static String http(String method,String url,String key,String body)throws Exception{
        HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
        c.setRequestMethod(method);c.setConnectTimeout(20000);c.setReadTimeout(90000);
        c.setRequestProperty("Content-Type","application/json");
        if(key!=null&&!key.isEmpty())c.setRequestProperty("Authorization","Bearer "+key);
        if(body!=null){c.setDoOutput(true);OutputStream o=c.getOutputStream();o.write(body.getBytes(StandardCharsets.UTF_8));o.close();}
        int code=c.getResponseCode();
        InputStream in=code>=200&&code<300?c.getInputStream():c.getErrorStream();
        String s=""; if(in!=null){ByteArrayOutputStream o=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;while((n=in.read(buf))>0)o.write(buf,0,n);s=o.toString("UTF-8");}
        if(code<200||code>=300)throw new Exception("HTTP "+code+" "+(s.length()>300?s.substring(0,300):s));
        return s;
    }
    public static void test(String base,String key,String model,Cb cb){
        new Thread(()->{
            try{
                JSONObject req=new JSONObject();req.put("model",model);req.put("max_tokens",5);
                JSONArray ms=new JSONArray();JSONObject m=new JSONObject();m.put("role","user");m.put("content","hi");ms.put(m);req.put("messages",ms);
                http("POST",endpoint(base),key,req.toString());
                cb.ok(new JSONObject());
            }catch(Exception e){cb.err(e.getMessage()==null?"连接失败":e.getMessage());}
        }).start();
    }
    // productsDesc: product list text, empty if none configured
    public static void recognize(String base,String key,String model,String text,String imageB64,String productsDesc,String date,Cb cb){
        new Thread(()->{
            try{
                StringBuilder sys=new StringBuilder();
                sys.append("你是严谨的记账识别助手。把用户消息拆成账目，只输出JSON，不要解释。格式：");
                sys.append("{\"items\":[{\"product\":\"产品名\",\"amount\":整数或null,\"uncertain\":true/false,\"reason\":\"不确定原因，没有则空\"}],");
                sys.append("\"issues\":[{\"label\":\"原文片段\",\"amount\":整数或null,\"reason\":\"问题说明\"}]}。");
                sys.append("规则：金额必须是整数元，价格从用户报价取；没报价amount为null；套餐记一条整套价不拆开；");
                sys.append("产品、金额任一拿不准（看不清、含糊、多个可能值）时uncertain=true并写明reason，绝不猜测；");
                sys.append("完全识别不出来时items为空，issues里写清原因。当前记账日期：").append(date).append("。");
                if(productsDesc!=null&&!productsDesc.isEmpty()){
                    sys.append("账上只能出现以下设置好的产品，items里的product必须与列表名称完全一致：\n").append(productsDesc);
                    sys.append("\n不在列表里的内容不要放进items，放进issues并说明不在产品列表。简称口语说法对应到列表产品。");
                }else{
                    sys.append("未设置产品列表，按原文自由识别项目名。");
                }
                JSONObject req=new JSONObject();req.put("model",model);req.put("temperature",0);
                JSONArray ms=new JSONArray();
                JSONObject sm=new JSONObject();sm.put("role","system");sm.put("content",sys.toString());ms.put(sm);
                JSONObject um=new JSONObject();um.put("role","user");
                if(imageB64!=null&&!imageB64.isEmpty()){
                    JSONArray parts=new JSONArray();
                    JSONObject tp=new JSONObject();tp.put("type","text");tp.put("text",text==null||text.isEmpty()?"识别图片中的账目":text);parts.put(tp);
                    JSONObject ip=new JSONObject();ip.put("type","image_url");
                    JSONObject iu=new JSONObject();iu.put("url","data:image/jpeg;base64,"+imageB64);ip.put("image_url",iu);parts.put(ip);
                    um.put("content",parts);
                }else um.put("content",text==null?"":text);
                ms.put(um);req.put("messages",ms);
                String resp=http("POST",endpoint(base),key,req.toString());
                JSONObject r=new JSONObject(resp);
                String content=r.getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content","");
                content=content.trim();
                if(content.startsWith("```")){int a=content.indexOf('\n');int b=content.lastIndexOf("```");if(a>=0&&b>a)content=content.substring(a+1,b).trim();}
                int a=content.indexOf('{'),b=content.lastIndexOf('}');
                if(a<0||b<=a)throw new Exception("模型没有返回可解析的账单");
                cb.ok(new JSONObject(content.substring(a,b+1)));
            }catch(Exception e){cb.err(e.getMessage()==null?"识别失败":e.getMessage());}
        }).start();
    }
}
