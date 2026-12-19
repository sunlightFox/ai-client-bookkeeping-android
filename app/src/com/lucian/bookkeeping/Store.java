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
            // 大模型默认：DeepSeek 地址 + deepseek-flash 模型（API Key 仍需用户自己填）
            // 老版本未改过的默认地址（OpenAI + 空模型）自动迁移到新默认，用户自己改过的不覆盖
            String baseUrl=st.optString("baseUrl",""),model=st.optString("model","");
            if(baseUrl.isEmpty()||(baseUrl.equals("https://api.openai.com/v1")&&model.isEmpty()))
                st.put("baseUrl","https://api.deepseek.com/chat/completions");
            if(!st.has("apiKey"))st.put("apiKey","");
            if(model.isEmpty())st.put("model","deepseek-flash");
            if(!st.has("specialProductId"))st.put("specialProductId","");
            // 独特产品分地区：香港、澳门各一个，数量共用一个。
            // 老的单一独特产品迁移时复制到两个地区，保持原有账单算法不变。
            if(!st.has("specialProductIdHk"))st.put("specialProductIdHk",st.optString("specialProductId",""));
            if(!st.has("specialProductIdMo"))st.put("specialProductIdMo",st.optString("specialProductId",""));
            if(!st.has("specialQty"))st.put("specialQty",1);
            if(!st.has("lastRegion"))st.put("lastRegion","hk");
            // 默认数字产品 1~49（方便测试）：只补一次，删掉后不会再自动加回来
            if(!st.optBoolean("numericProductsSeeded")){
                JSONArray prods=root.getJSONArray("products");
                for(int i=1;i<=49;i++){
                    String name=String.valueOf(i);boolean exists=false;
                    for(int j=0;j<prods.length();j++){JSONObject pr=prods.optJSONObject(j);
                        if(pr!=null&&pr.optString("name").equals(name)){exists=true;break;}}
                    if(!exists){JSONObject pr=new JSONObject();
                        pr.put("id",uid());pr.put("name",name);pr.put("kind","single");
                        prods.put(pr);}
                }
                st.put("numericProductsSeeded",true);
            }
            // 默认测试套餐用生肖命名，A 从马开始：马羊猴鸡狗猪鼠牛虎兔龙蛇（包含数字产品）：只补一次，删掉不自动加回，
            // 已有同名产品不覆盖；套餐里用到的数字产品不存在时一并补上
            if(!st.optBoolean("letterPackagesSeeded")){
                JSONArray prods=root.getJSONArray("products");
                String[][] pkgs={
                    {"马","1","13","25","37","49"},
                    {"羊","2","14","26","38"},
                    {"猴","3","15","27","39"},
                    {"鸡","4","16","28","40"},
                    {"狗","5","17","29","41"},
                    {"猪","6","18","30","42"},
                    {"鼠","7","19","31","43"},
                    {"牛","8","20","32","44"},
                    {"虎","9","21","33","45"},
                    {"兔","10","22","34","46"},
                    {"龙","11","23","35","47"},
                    {"蛇","12","24","36","48"}};
                for(String[] pkg:pkgs){
                    boolean exists=false;
                    for(int j=0;j<prods.length();j++){JSONObject pr=prods.optJSONObject(j);
                        if(pr!=null&&pr.optString("name").equals(pkg[0])){exists=true;break;}}
                    if(exists)continue;
                    JSONArray includes=new JSONArray();
                    for(int k=1;k<pkg.length;k++){
                        String pid=null;
                        for(int j=0;j<prods.length();j++){JSONObject pr=prods.optJSONObject(j);
                            if(pr!=null&&pr.optString("name").equals(pkg[k])){
                                pid=pr.optString("id");break;}}
                        if(pid==null){JSONObject pr=new JSONObject();
                            pr.put("id",uid());pr.put("name",pkg[k]);pr.put("kind","single");
                            prods.put(pr);pid=pr.optString("id");}
                        includes.put(pid);
                    }
                    JSONObject pr=new JSONObject();
                    pr.put("id",uid());pr.put("name",pkg[0]);pr.put("kind","package");
                    pr.put("includes",includes);
                    prods.put(pr);
                }
                st.put("letterPackagesSeeded",true);
            }
            // 去掉 50 和 AA 套餐（已装的旧数据迁移一次）；独特产品若指向被删产品则清空。历史账单快照不受影响。
            if(!st.optBoolean("trimTo48Done")){
                JSONArray prods=root.getJSONArray("products");
                java.util.Set<String> removeIds=new java.util.HashSet<>();
                for(int j=prods.length()-1;j>=0;j--){JSONObject pr=prods.optJSONObject(j);
                    if(pr==null)continue;
                    String nm=pr.optString("name");
                    if(nm.equals("50")||nm.equals("AA")){
                        removeIds.add(pr.optString("id"));prods.remove(j);}}
                for(int j=0;j<prods.length();j++){JSONObject pr=prods.optJSONObject(j);
                    if(pr==null)continue;
                    JSONArray inc=pr.optJSONArray("includes");
                    if(inc!=null)for(int k=inc.length()-1;k>=0;k--)
                        if(removeIds.contains(inc.optString(k)))inc.remove(k);}
                for(String key:new String[]{"specialProductId","specialProductIdHk","specialProductIdMo"})
                    if(removeIds.contains(st.optString(key,"")))st.put(key,"");
                st.put("trimTo48Done",true);
            }
            // 套餐改用生肖命名：A鼠 B牛 C虎 D兔 E龙 F蛇 G马 H羊 I猴 J鸡 K狗 L猪（迁移一次）
            // 已记账单里的套餐名同步改名，独特产品按 id 引用不受影响
            if(!st.optBoolean("zodiacPackagesDone")){
                String[] letters={"A","B","C","D","E","F","G","H","I","J","K","L"};
                String[] zodiac={"鼠","牛","虎","兔","龙","蛇","马","羊","猴","鸡","狗","猪"};
                JSONArray prods=root.getJSONArray("products");
                JSONArray bills=root.getJSONArray("bills");
                for(int i=0;i<letters.length;i++){
                    for(int j=0;j<prods.length();j++){JSONObject pr=prods.optJSONObject(j);
                        if(pr==null||!pr.optString("kind").equals("package")
                            ||!pr.optString("name").equals(letters[i]))continue;
                        String pid=pr.optString("id");
                        pr.put("name",zodiac[i]);
                        for(int b=0;b<bills.length();b++){JSONObject bill=bills.optJSONObject(b);
                            JSONArray its=bill==null?null:bill.optJSONArray("items");
                            if(its==null)continue;
                            for(int k=0;k<its.length();k++){JSONObject it=its.optJSONObject(k);
                                if(it!=null&&(pid.equals(it.optString("productId"))
                                    ||letters[i].equals(it.optString("name"))))
                                    it.put("name",zodiac[i]);}}
                    }
                }
                st.put("zodiacPackagesDone",true);
            }
            // 生肖从马开始算：A马 B羊 C猴 D鸡 E狗 F猪 G鼠 H牛 I虎 J兔 K龙 L蛇（迁移一次）。
            // 按套餐包含的最小数字产品认组（1组->马，2组->羊，…，12组->蛇），
            // 已记账单按 productId 同步套餐名；产品 49 加回来并算进马套餐。
            if(!st.optBoolean("horseStartDone")){
                String[] rotated={"马","羊","猴","鸡","狗","猪","鼠","牛","虎","兔","龙","蛇"};
                JSONArray prods=root.getJSONArray("products");
                JSONArray bills=root.getJSONArray("bills");
                String id49=null;
                for(int j=0;j<prods.length();j++){JSONObject pr=prods.optJSONObject(j);
                    if(pr!=null&&pr.optString("name").equals("49"))id49=pr.optString("id");}
                if(id49==null){JSONObject pr=new JSONObject();
                    pr.put("id",uid());pr.put("name","49");pr.put("kind","single");
                    prods.put(pr);id49=pr.optString("id");}
                for(int j=0;j<prods.length();j++){JSONObject pr=prods.optJSONObject(j);
                    if(pr==null||!pr.optString("kind").equals("package"))continue;
                    JSONArray inc=pr.optJSONArray("includes");
                    if(inc==null||inc.length()==0)continue;
                    int min=Integer.MAX_VALUE;
                    for(int k=0;k<inc.length();k++){
                        JSONObject ip=null;
                        for(int x=0;x<prods.length();x++){JSONObject q=prods.optJSONObject(x);
                            if(q!=null&&q.optString("id").equals(inc.optString(k))){ip=q;break;}}
                        if(ip!=null){try{min=Math.min(min,Integer.parseInt(ip.optString("name")));}
                            catch(Exception ignored){}}
                    }
                    if(min<1||min>12)continue;
                    String pid=pr.optString("id");
                    pr.put("name",rotated[min-1]);
                    if(min==1){
                        boolean has49=false;
                        for(int k=0;k<inc.length();k++)if(inc.optString(k).equals(id49))has49=true;
                        if(!has49)inc.put(id49);
                    }
                    for(int b=0;b<bills.length();b++){JSONObject bill=bills.optJSONObject(b);
                        JSONArray its=bill==null?null:bill.optJSONArray("items");
                        if(its==null)continue;
                        for(int k=0;k<its.length();k++){JSONObject it=its.optJSONObject(k);
                            if(it!=null&&pid.equals(it.optString("productId")))
                                it.put("name",rotated[min-1]);}}
                }
                st.put("horseStartDone",true);
            }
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
    // 独特产品分地区：香港、澳门各选一个，数量共用一个（可为负数，默认 1）。
    // 条目里存的 amount 始终是乘数量之前的基础金额，实际金额按账单地区与当前设置动态计算，
    // 所以改设置后，所有新旧账单立即按新设置重算，不会重复乘。
    // region: "hk" 香港 / "mo" 澳门 / "" 老账单未标记（用迁移前的单一独特产品）
    public String specialProductId(String region){
        if("hk".equals(region))return settings().optString("specialProductIdHk","");
        if("mo".equals(region))return settings().optString("specialProductIdMo","");
        return settings().optString("specialProductId","");
    }
    public int specialQty(){return settings().optInt("specialQty",1);}
    boolean matchesSpecial(String productId,String name,String region){
        String sid=specialProductId(region);
        if(sid.isEmpty())return false;
        if(sid.equals(productId))return true;
        JSONObject prod=product(sid);
        return prod!=null&&prod.optString("name").equals(name);
    }
    public boolean isSpecialItem(JSONObject item,String region){
        return item!=null&&matchesSpecial(item.optString("productId"),item.optString("name"),region);
    }
    // 是否需要在账单里显示数量公式并深绿色标记（数量为 1 时不显示、不标记）
    public boolean showSpecialQty(JSONObject item,String region){
        return specialQty()!=1&&isSpecialItem(item,region);
    }
    // 套餐内某个具体产品是否对上该地区的独特产品（按 id 或名称匹配快照）
    public boolean isSpecialIncluded(JSONObject inc,String region){
        return inc!=null&&matchesSpecial(inc.optString("productId"),inc.optString("name"),region);
    }
    public int specialIncludedCount(JSONObject item,String region){
        JSONArray inc=item==null?null:item.optJSONArray("includes");int n=0;
        if(inc!=null)for(int i=0;i<inc.length();i++)if(isSpecialIncluded(inc.optJSONObject(i),region))n++;
        return n;
    }
    // 套餐是否涉及该地区的独特产品（套餐本身是独特产品，或套餐里包含独特产品），涉及才展开明细
    public boolean involvesSpecial(JSONObject item,String region){
        return specialQty()!=1&&item!=null
            &&(isSpecialItem(item,region)||specialIncludedCount(item,region)>0);
    }
    public int effectiveAmount(JSONObject item,String region){
        if(item==null)return 0;
        int amt=item.optInt("amount",0);
        JSONArray inc=item.optJSONArray("includes");
        if(inc!=null&&inc.length()>0&&!isSpecialItem(item,region)){
            // 套餐本身不是独特产品：只乘套餐里对上的那个产品，其他不变
            int t=0;
            for(int i=0;i<inc.length();i++){JSONObject o=inc.optJSONObject(i);if(o==null)continue;
                t+=o.optInt("amount",0)*(isSpecialIncluded(o,region)?specialQty():1);}
            return t;
        }
        return isSpecialItem(item,region)?amt*specialQty():amt;
    }
    // 修改账单时，输入的基础价格（套餐为单价、单个为金额）换算到实际金额的倍数
    public int editMultiplier(JSONObject item,String region){
        if(item!=null&&item.has("unitPrice")){
            int count=item.optInt("count",1);
            if(isSpecialItem(item,region))return count*specialQty();
            return count+specialIncludedCount(item,region)*(specialQty()-1);
        }
        return isSpecialItem(item,region)?specialQty():1;
    }
    public int billTotal(JSONObject bill){
        if(bill==null||bill.optBoolean("void"))return 0;
        int t=0;JSONArray items=bill.optJSONArray("items");
        if(items!=null)for(int i=0;i<items.length();i++)t+=effectiveAmount(items.optJSONObject(i),bill.optString("region"));
        return t;
    }
    public int contactDayTotal(String contactId,String date){
        int t=0;for(int i=0;i<bills().length();i++){JSONObject b=bills().optJSONObject(i);
            if(b!=null&&b.optString("contactId").equals(contactId)&&b.optString("date").equals(date))t+=billTotal(b);}
        return t;
    }
}
