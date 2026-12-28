pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/bitify.circom";

// Prove "this payment is within the limit I committed to" without showing the limit.
template QuietLimit() {
    signal input commitment;
    signal input payee;
    signal input amount;
    signal input paymentId;

    signal input limit;
    signal input salt;

    component h = Poseidon(3);
    h.inputs[0] <== payee;
    h.inputs[1] <== limit;
    h.inputs[2] <== salt;
    h.out === commitment;

    component amountBits = Num2Bits(64);
    amountBits.in <== amount;
    component limitBits = Num2Bits(64);
    limitBits.in <== limit;

    component positive = GreaterThan(64);
    positive.in[0] <== amount;
    positive.in[1] <== 0;
    positive.out === 1;

    component within = LessEqThan(64);
    within.in[0] <== amount;
    within.in[1] <== limit;
    within.out === 1;

    // Ties the proof to one payment.
    signal idSquared <== paymentId * paymentId;
}

component main {public [commitment, payee, amount, paymentId]} = QuietLimit();
