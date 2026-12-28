pragma circom 2.0.0;

// Drop-in for circomlib's Poseidon with constants made for BLS12-381.
// Same template name, same inputs, same output, so circuits don't change.
// Constants: poseidon-bls12381-circom (MIT).
include "poseidon255.circom";

template Poseidon(nInputs) {
    signal input inputs[nInputs];
    signal output out;

    component h = Poseidon255(nInputs);
    for (var i = 0; i < nInputs; i++) {
        h.in[i] <== inputs[i];
    }
    out <== h.out;
}
