package io.github.ryucho7.payflow;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

/** 익명 공간과 업무 규칙을 빠르게 검사한다. 외부 연동은 tests/check.py가 검증한다. */
class RulesTest {
    @Test void invalidOwnerAndId(){
        assertThrows(ResponseStatusException.class,()->App.visit("bad"));
        assertThrows(ResponseStatusException.class,()->App.check(new UUID(0,0)));
    }
    @Test void controls(){
        UUID id=UUID.randomUUID();
        assertEquals("shop",Wallet.destination(new Wallet.Order(id,"PAY",5000,null,null)));
        assertThrows(ResponseStatusException.class,()->Wallet.destination(new Wallet.Order(id,"SEND",100,null,"bank")));
        assertThrows(ResponseStatusException.class,()->Wallet.destination(new Wallet.Order(id,"REFUND",10,null,null)));
        assertThrows(ResponseStatusException.class,()->Wallet.destination(new Wallet.Order(id,"TOPUP",-1,null,null)));
    }
}
