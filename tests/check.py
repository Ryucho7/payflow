# 실행 중인 로컬 전용 서버에 합성 요청을 보낸다. 운영 주소나 실제 계정은 사용하지 않는다.
import json, uuid, secrets, concurrent.futures, time
from urllib.request import urlopen, Request
from urllib.error import HTTPError
def uid():return str(uuid.uuid4())
key=secrets.token_hex(32)
def call(path,body=None,status=200,area="cafe",user=key):
    headers={"X-Visit":user,"X-Area":area,"Content-Type":"application/json"}
    data=None if body is None else body if isinstance(body,bytes) else json.dumps(body).encode()
    req=Request("http://127.0.0.1:18412/api/"+path,data=data,headers=headers)
    try:
        with urlopen(req,timeout=25) as r:
            assert r.status==status,(path,r.status,status)
            if path=="track":return r.readline().decode()
            if path=="ask":return [json.loads(line[5:]) for line in r.read().decode().splitlines() if line.startswith("data:")]
            return json.load(r)
    except HTTPError as ex:
        if ex.code==status:return None
        raise
# 동시에 같은 충전을 열두 번 전송한 뒤 부분 환불과 잔액 대사를 확인한다.
def req(kind,amount,**extra):return dict(id=uid(),kind=kind,amount=amount,**extra)
r=req("TOPUP",50000)
with concurrent.futures.ThreadPoolExecutor(12) as pool:
    results=list(pool.map(lambda _:call("run",r),range(12)))
assert all(len(s["rows"])==1 and s["balances"]["me"]==50000 for s in results)
call("run",dict(r,amount=200),409)
p=req("PAY",45000)
call("run",p)
call("run",req("SEND",10000,target="min"),409)
call("run",req("REFUND",15000,original=p["id"]))
call("run",req("REFUND",30001,original=p["id"]),409)
assert call("run",req("REFUND",30000,original=p["id"]))["balances"]["me"]==50000
call("run",req("REFUND",1,original=p["id"]),409)
for _ in range(4):call("run",req("SEND",5,target="jun"))
denied=req("PAY",10)
s=call("run",denied)
assert call("run",denied)["alerts"]==1
assert s["ok"] and s["rejected"] and s["alerts"]==1 and s["days"][0]["net"]==0
assert call("state",user=secrets.token_hex(32))["rows"]==[]
print("12회 동시 충전, 중복, 환불 한도, 지갑 격리, 빈도 제한, 대사 확인")
