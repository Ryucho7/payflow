package io.github.ryucho7.payflow;

import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/** 가상 지갑의 쓰기와 조회. 실제 카드나 계좌를 입력받지 않는다. */
@RestController
@RequestMapping("/api")
public class Wallet {
    public record Order(UUID id,String kind,int amount,UUID original,String target) {}
    private final JdbcTemplate db;
    public Wallet(JdbcTemplate db){this.db=db;}

    /** 세션의 원장과 조회 잔액, 분개 합계가 같은 시점인지 확인한다. */
    @GetMapping("/state")
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ,readOnly=true)
    public Map<String,Object> state(@RequestHeader("X-Visit") String key){
        return snapshot(App.visit(key));
    }
    private Map<String,Object> snapshot(String user){
        var rows=db.queryForList("""
            select id,kind,amount,src,dst,original,at from journal where owner=? order by seq desc
            """,user);
        var balances=new TreeMap<String,Long>();
        db.queryForList("select account,points from balances where owner=?",user)
            .forEach(row->balances.put((String)row.get("account"),(Long)row.get("points")));
        var rebuilt=new TreeMap<String,Long>();
        db.queryForList("select account,sum(delta) total from entries where owner=? group by account",user)
            .forEach(row->rebuilt.put((String)row.get("account"),((Number)row.get("total")).longValue()));
        var daily=db.queryForList("""
            select (at at time zone 'Asia/Seoul')::date as "day",sum(delta) net,
            sum(abs(delta))/2 volume from entries where owner=? group by 1 order by 1 desc
            """,user);
        return Map.of("rows",rows,"balances",balances,"ok",rebuilt.equals(balances)&&
            rebuilt.values().stream().mapToLong(l->l).sum()==0,"days",daily,
            "alerts",db.queryForObject("select count(*) from audit where owner=?",Long.class,user));
    }
    /** 거래마다 상대 계정을 서버에서 정한다. 임의 계정으로 인출할 수 없다. */
    static String destination(Order o){
        if(o==null||o.kind()==null||o.amount()<1||o.amount()>100000||
           ("REFUND".equals(o.kind())!=(o.original()!=null))||
           (!"SEND".equals(o.kind())&&o.target()!=null))throw new ResponseStatusException(BAD_REQUEST);
        return switch(o.kind()){
            case "TOPUP","REFUND" -> "me";
            case "SEND" -> {
                if(!"min".equals(o.target())&&!"jun".equals(o.target()))throw new ResponseStatusException(BAD_REQUEST);
                yield o.target();
            }
            case "PAY" -> "shop";
            default -> throw new ResponseStatusException(BAD_REQUEST);
        };
    }
    /** 같은 지갑의 동시 송금과 중복 환불을 직렬화한다. 거절된 시도도 감사용으로 분리한다. */
    @PostMapping("/run")
    @Transactional
    public Map<String,Object> run(@RequestHeader("X-Visit") String user,@RequestBody Order o){
        App.visit(user);
        String dst=destination(o);
        var id=App.check(o.id());
        db.query("select pg_advisory_xact_lock(hashtextextended(?,0))",rs->{},user);
        var prev=db.queryForList("select * from journal where owner=? and id=?",user,id);
        if(!prev.isEmpty()){
            var r=prev.getFirst();
            if(!o.kind().equals(r.get("kind"))||!dst.equals(r.get("dst"))||
                !Objects.equals(o.original(),r.get("original"))||!Objects.equals(o.amount(),r.get("amount")))
                throw new ResponseStatusException(CONFLICT);
            return snapshot(user);
        }
        // 거절 응답을 받지 못한 사용자가 같은 번호를 재전송해도 나중에 승인하지 않는다.
        if(db.queryForObject("select count(*) from audit where owner=? and id=?",Long.class,user,id)>0){
            var result=new HashMap<>(snapshot(user));
            result.put("rejected",true);
            return result;
        }
        String src=switch(o.kind()){case "TOPUP"->"bank";case "REFUND"->"shop";default->"me";};
        if(o.original()!=null){
            var available=db.queryForObject("""
                select coalesce(sum(case when id=? and kind='PAY' then amount
                when original=? then -amount else 0 end),0) from journal where owner=?
                """,Long.class,o.original(),o.original(),user);
            if(available<o.amount())throw new ResponseStatusException(CONFLICT);
        }
        if(src.equals("me")&&db.queryForObject(
            "select coalesce(sum(points),0) from balances where owner=? and account='me'",Long.class,user)<o.amount())
            throw new ResponseStatusException(CONFLICT);
        // 짧은 시간에 반복된 출금은 처리하지 않고 이유를 기록한다.
        if(src.equals("me")&&db.queryForObject("""
            select count(*) from journal where owner=? and src='me' and at>clock_timestamp()-interval '1 minute'
            """,Long.class,user)>=5){
            db.update("insert into audit(owner,id,reason) values(?,?,'FREQUENCY')",user,id);
            var result=new HashMap<>(snapshot(user));
            result.put("rejected",true);
            return result;
        }
        db.update("insert into journal(owner,id,kind,amount,src,dst,original) values(?,?,?,?,?,?,?)",
            user,id,o.kind(),o.amount(),src,dst,o.original());
        change(user,src,-o.amount());
        change(user,dst,o.amount());
        return snapshot(user);
    }
    /** 분개와 잔액 반영은 반드시 같은 트랜잭션에서 처리한다. */
    private void change(String u,String account,int amount){
        db.update("""
            insert into balances(owner,account,points) values(?,?,?)
            on conflict (owner,account) do update set points=balances.points+excluded.points
            """,u,account,amount);
    }
}
