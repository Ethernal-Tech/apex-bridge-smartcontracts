import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";
import { BITCOIN_PRECOMPILE_ADDRESS, deployBridgeFixture, installBitcoinPrecompileMock } from "./fixtures";

describe("Validators Contract", function () {
  it("addValidatorChainData from Validators SC should revert if not called by Bridge SC", async function () {
    await expect(
      validatorsc.connect(owner).addValidatorChainData(1, owner.address, validatorCardanoData)
    ).to.be.revertedWithCustomError(bridge, "NotRegistration");
  });

  it("setValidatorsChainData from Validators SC should revert if not called by Bridge SC", async function () {
    await expect(
      validatorsc.connect(owner).setValidatorsChainData(1, validatorAddressChainData)
    ).to.be.revertedWithCustomError(bridge, "NotRegistration");
  });
  describe("isBitcoinSignatureValid", function () {
    const data = "0x01" + "ab".repeat(100);
    // key ends in 0x00, so reading the count from the wrong offset (31) gives 0
    const key = "0x" + "11".repeat(31) + "00";
    const keyHex = "0x" + "11".repeat(31) + "00";
    const witness = (count: number, k = keyHex) => k + count.toString(16).padStart(2, "0") + "cd".repeat(66 * count);
    const abi = ethers.AbiCoder.defaultAbiCoder();

    describe("gas forwarded to the precompile", function () {
      beforeEach(async function () {
        const mock = await installBitcoinPrecompileMock(false);
        await mock.setGasCheck(true);
      });

      it("mock rejects a call with too little gas", async function () {
        const calldata = abi.encode(["bytes", "bytes", "bytes32", "bool"], [data, witness(10), key, true]);
        const res = await ethers.provider.call({ to: BITCOIN_PRECOMPILE_ADDRESS, data: calldata, gasLimit: 80000 });
        expect(abi.decode(["bool"], res)[0]).to.be.false;
      });

      for (const count of [1, 2, 10, 80]) {
        it(`forwards 30000 + 3500 * ${count} gas for a witness with ${count} signature(s)`, async function () {
          expect(await validatorsc.isBitcoinSignatureValid(data, witness(count), key, true)).to.be.true;
        });
      }

      it("does not call the precompile for a witness with 0 signatures", async function () {
        expect(await validatorsc.isBitcoinSignatureValid(data, witness(0), key, true)).to.be.false;
      });

      it("forwards 30000 gas for a proof of possession", async function () {
        expect(await validatorsc.isBitcoinSignatureValid(data, "0x" + "22".repeat(64), key, false)).to.be.true;
      });
    });

    describe("malformed signatures never reach the precompile", function () {
      beforeEach(async function () {
        // accepts everything, so only the length checks in Validators can reject
        await installBitcoinPrecompileMock(false);
      });

      it("accepts well formed witnesses and proofs", async function () {
        expect(await validatorsc.isBitcoinSignatureValid(data, witness(3), key, true)).to.be.true;
        expect(await validatorsc.isBitcoinSignatureValid(data, "0x" + "22".repeat(64), key, false)).to.be.true;
      });

      it("rejects 0, 32 and 33 byte witnesses", async function () {
        for (const sig of ["0x", keyHex, keyHex + "01"]) {
          expect(await validatorsc.isBitcoinSignatureValid(data, sig, key, true)).to.be.false;
        }
      });

      it("rejects a witness whose length does not match its count", async function () {
        expect(await validatorsc.isBitcoinSignatureValid(data, witness(3) + "00", key, true)).to.be.false;
        expect(await validatorsc.isBitcoinSignatureValid(data, witness(3).slice(0, -2), key, true)).to.be.false;
        expect(await validatorsc.isBitcoinSignatureValid(data, witness(2), key, true)).to.be.true;
        expect(await validatorsc.isBitcoinSignatureValid(data, keyHex + "03" + "cd".repeat(66 * 2), key, true)).to.be
          .false;
      });

      it("rejects a witness whose embedded key differs from the registered key", async function () {
        const other = "0x" + "33".repeat(31) + "00";
        expect(await validatorsc.isBitcoinSignatureValid(data, witness(2, other), key, true)).to.be.false;
        expect(await validatorsc.isBitcoinSignatureValid(data, witness(2, keyHex), keyHex, true)).to.be.true;
      });

      it("rejects a witness with more than 80 signatures", async function () {
        expect(await validatorsc.isBitcoinSignatureValid(data, witness(81), key, true)).to.be.false;
      });

      it("rejects a proof of possession that is not 64 bytes", async function () {
        expect(await validatorsc.isBitcoinSignatureValid(data, "0x" + "22".repeat(63), key, false)).to.be.false;
        expect(await validatorsc.isBitcoinSignatureValid(data, "0x" + "22".repeat(65), key, false)).to.be.false;
      });
    });

    it("rejects the right witness with the wrong key", async function () {
      const mock = await installBitcoinPrecompileMock(true);
      const w = witness(2);
      const hash = (k: string) =>
        ethers.keccak256(abi.encode(["bytes", "bytes", "bytes32", "bool"], [data, w, k, true]));
      await mock.allow(hash(key), true);

      expect(await validatorsc.isBitcoinSignatureValid(data, w, key, true)).to.be.true;
      expect(await validatorsc.isBitcoinSignatureValid(data, w, ethers.zeroPadValue("0x1235", 32), true)).to.be.false;
    });
  });

  let bridge: any;
  let owner: any;
  let validatorsc: any;
  let validatorCardanoData: any;
  let validatorAddressChainData: any;

  beforeEach(async function () {
    const fixture = await loadFixture(deployBridgeFixture);

    bridge = fixture.bridge;
    owner = fixture.owner;
    validatorsc = fixture.validatorsc;
    validatorCardanoData = fixture.validatorCardanoData;
    validatorAddressChainData = fixture.validatorAddressChainData;
  });
});
